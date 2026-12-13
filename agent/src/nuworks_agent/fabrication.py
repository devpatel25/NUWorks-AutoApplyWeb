"""FR-TLR-5: deterministic no-fabrication check for generated documents.

Pure: no I/O, no network, no logging. ``check_no_fabrication`` returns every claim in
``content`` that cannot be traced to the sources, once each, in first-seen order;
[] means pass. Claims are data. Callers must not log their text (resume content).

Sources are ``profile`` plus ``projects``. The caller passes ``projects`` already
filtered to ticked GitHub repos and manual entries. A ``profile["projects"]`` row is a
source only if it is manual (``source`` absent or "manual", and no
``repo_full_name``). Repo-backed rows count only when they arrive via ``projects``.
Only the fields below are evidence: per record its identity fields, tech lists and
bullets/summary/description/highlights, plus readme_excerpt for projects only and the
GPA for education only, as strings or lists of strings. Any other key or shape (pasted job text, a skills mapping) is
never evidence. Job text is never a source; there is no job parameter.

Provisional input shape (align with ConfigResponse.profile once the contract lands):
  profile:  contact{...}, education[{school, degree, field, start, end, gpa?}],
            experience[{employer, title, start, end, bullets[]}],
            projects[{title, summary, tech[], start?, end?}], skills[]
  projects: [{title, repo_full_name?, url?, summary, tech[], languages[]?, topics[]?}]
  content:  contact{...}; education/experience/projects entries holding the
            structured keys above plus free-text keys (bullets, summary, description,
            highlights: a string or a list of strings); skills[]; top-level free text
            (summary, body, ...: a string or a list of strings). Anything else is a
            ``shape`` claim.
Dates are "YYYY-MM" or "YYYY"; "present" is allowed as an end.

Authorised skills are the profile ``skills`` plus tech/languages/topics of the source
projects. A project row may only name its own project's tech. Tech names in prose
(_TECH, also inside "Java-based") must be authorised.

Each generated row is explained by ONE source record. Identity fields narrow the
candidates (employer+title, school+degree+field+GPA, project title/name and exact
repo_full_name; titles keep + and #). Dates, URL, tech and every free-text sentence
are then checked against each candidate alone, and the claims of the best single
candidate are returned, so a row cannot borrow facts from two records.

A free-text sentence is split into clauses (at commas, semicolons, "and" and "but";
a clause with no words, like "and in 2022", stays with the clause before it). Each
clause must be an ordered abridgment of one source CLAUSE (source sentences are split
the same way, so separate source clauses never recombine); independent clauses may
come in any order:
  - its content words, quantities and (if the source sentence has any) dates appear
    in the source sentence in the same order, so swapped metrics, swapped dates and
    swapped actor/object ("The students mentored the engineer") do not match;
  - words may be dropped, but never a negation ("Never managed a team"), a modal or
    intent word ("Proposed to reduce" is not "Reduced"), a passive "by" ("was
    mentored by"), a direction ("to" / "from") or a condition ("only if ..."),
    wherever it sits in the source clause; none may be added, except the record's
    own names and tech; a bare count keeps the word it counts ("5 teams of
    interns" does not support "5 interns");
  - lowercase and sentence-initial words match up to two inflections (handled =
    handling; production != product), with bounded verb classes (cut = reduced =
    lowered; increased = raised = boosted; built = created = developed =
    implemented = wrote); other capitalised words, such as employer names, must
    match in full ("Amazonia" is not "Amazon");
  - a quantity keeps its sign (incl. +-), currency, unit, scale, fraction, range,
    bound and role: "to 30%", "about 30%", "30% baseline", "100+", "20-30" and
    "30%"/"100"/"30" all differ; "12 times" is "12x"; "$30" is
    not "\N{EURO SIGN}30"; spelled-out counts and Unicode digits are read.
Dates ("Oct. 2024", "2024-07", "2023-2024", "between 2020-04 and 2021-04", "since
2020-01", "2020-02 to present", a trailing ", 2024") must lie, as ordered units, in
the span of ONE record that supports their own clause; a source date matches a
generated date that contains it ("in 2024" covers "in June 2024"); "since" and "present" need an ongoing record; "from X" / "until
X" need the record to start / end in X. A year pair followed by a plural noun ("from
2010 to 2020 requests") is a count, not a date. Capitalised names must appear in
full in the sources; names keep punctuation between digits ("v1.2" != "v12"). Quoted
text is checked like any other text. Every unsupported clause is reported: by its own number, skill
or entity claim, or else by a ``prose`` claim for the sentence. Nothing is exempt:
greetings, sign-offs and target-employer mentions belong in the template.

Known limits (errs toward blocking): synonyms outside the verb classes are blocked;
roles are inferred from word order and a fixed keep-list, not a parser; "one" is not
read as a quantity; a month name without a year is not dated; lowercase "go" and
"swift" always count as tech names.
"""

import re
import unicodedata
from collections.abc import Iterable, Iterator, Mapping, Sequence
from dataclasses import dataclass, field
from decimal import Decimal, InvalidOperation
from functools import lru_cache
from itertools import pairwise
from typing import Literal
from urllib.parse import urlsplit

Kind = Literal[
    "employer", "title", "date", "skill", "project", "number", "education",
    "contact", "entity", "prose", "shape",
]  # fmt: skip
YM = tuple[int, int]  # (year, month)
Span = tuple[YM, YM]
Entry = Mapping[str, object]

_SECTIONS = ("education", "experience", "projects", "skills")
_SKILL_KEYS = ("tech", "languages", "topics")
_FREE_KEYS = frozenset({"bullets", "summary", "description", "highlights"})
_ID_KEYS: dict[str, tuple[str, ...]] = {
    "experience": ("employer", "title"),
    "education": ("school", "degree", "field"),
    "projects": ("title", "name", "repo_full_name"),
}
_ALLOWED: dict[str, frozenset[str]] = {
    "experience": frozenset({"employer", "title", "start", "end", *_SKILL_KEYS}),
    "education": frozenset({"school", "degree", "field", "gpa", "start", "end"}),
    "projects": frozenset(
        {"title", "name", "repo_full_name", "url", "start", "end", *_SKILL_KEYS}
    ),
}
# The only source keys read as fact sentences, per record type; any other key is never
# evidence ("readme_excerpt" only for projects, GPA only for education).
_FACT_KEYS: dict[str, frozenset[str]] = {
    "experience": _FREE_KEYS,
    "education": _FREE_KEYS,
    "projects": _FREE_KEYS | {"readme_excerpt"},
}

_I = re.ASCII | re.IGNORECASE
_MONTH_NUM = {m: i + 1 for i, m in enumerate((
    "jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec",
))}  # fmt: skip
_MON = (
    r"(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?"
    r"|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\.?"
)
_ATOM = r"(?:\b" + _MON + r"\s+)?\b(?:19|20)\d\d(?:-\d\d?)?\b"
_OPEN = r"\bpresent\b|\bnow\b|\bcurrent\b"
_DASH = r"[-\N{EN DASH}\N{EM DASH}]"
# A year pair followed by a plural unit is a count ("from 2010 to 2020 requests").
_YEAR_COUNT = re.compile(
    r"(?<![-+\N{MINUS SIGN}\N{PLUS-MINUS SIGN}\w.])(?P<a>(?:19|20)\d\d)\s*(?:"
    + _DASH
    + r"|\bto\b)\s*(?P<b>(?:19|20)\d\d)\b"
    r"(?=\s+(?P<w>[a-z]+))",
    _I,
)
_BETWEEN = re.compile(
    r"\bbetween\s+(?P<a>" + _ATOM + r")\s+and\s+(?P<b>" + _ATOM + "|" + _OPEN + ")",
    _I,
)
_RANGE = re.compile(
    r"(?:\bfrom\s+)?(?P<a>"
    + _ATOM
    + r")\s*(?:"
    + _DASH
    + r"|\bto\b|\buntil\b|\bthrough\b)\s*"
    r"(?P<b>" + _ATOM + "|" + _OPEN + ")",
    _I,
)
_SINGLE = re.compile(
    r"(?:\b(?P<pre>in|since|from|during|until|through)\s+)?(?P<a>" + _ATOM + ")", _I
)
_ATOM_PARTS = re.compile(r"(?:(?P<mon>[a-z]+)\.?\s+)?(?P<y>\d{4})(?:-(?P<m>\d\d?))?")
_UNIT = (
    r"(?:\s?(?P<pct>%|percent\b|per cent\b)|\s?(?P<times>\N{MULTIPLICATION SIGN}"
    r"|x\b|times\b)|\s(?P<scale>thousand|million|billion|trillion)\b)?"
)
_UNIT += r"(?:\s(?P<post>baseline)\b)?"
# A qualifier is part of the quantity: "to 30%", "about 30%" and "30%" all differ.
_QUAL_WORDS = {
    "to": "to", "from": "from", "about": "about", "approximately": "about",
    "around": "about", "roughly": "about", "~": "about", "nearly": "nearly",
    "almost": "nearly", "over": "over", "above": "over", "more than": "over",
    "under": "under", "below": "under", "less than": "under", "fewer than": "under",
    "up to": "up to", "at most": "up to", "at least": "at least",
}  # fmt: skip
_TO = (
    r"(?:(?P<qual>\b(?:up to|at most|at least|more than|less than|fewer than|to|from"
    r"|about|approximately|around|roughly|nearly|almost|over|above|under|below)\s+"
    r"|~\s*))?"
)
_NUMBER = re.compile(
    _TO + r"(?<![\w.])(?P<sign>[-+\N{MINUS SIGN}\N{PLUS-MINUS SIGN}](?=[$"
    r"\N{EURO SIGN}\N{POUND SIGN}\N{YEN SIGN}]?\.?\d))?"
    r"(?P<cur>[$\N{EURO SIGN}\N{POUND SIGN}\N{YEN SIGN}])?"
    r"(?P<num>\d+/\d+(?![\d/])|\d+(?:,\d{3})*(?:\.\d+)?|\.\d+)"
    r"(?:\s*[-\N{EN DASH}]\s*(?P<num2>\d+(?:,\d{3})*(?:\.\d+)?)(?![\d/]))?"
    r"(?P<plus>\+)?(?P<suf>[a-z]+\b)?" + _UNIT,
    _I,
)
_ONES = {w: i + 1 for i, w in enumerate((
    "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten",
    "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen",
    "eighteen", "nineteen",
))}  # fmt: skip
_TENS = {w: 10 * (i + 2) for i, w in enumerate((
    "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety",
))}  # fmt: skip
# "one" stays a word ("one of the first"), so it must appear in the source.
_NUM_WORD = re.compile(
    _TO
    + r"(?<![\w-])(?P<w>(?:"
    + "|".join(_TENS)
    + r")(?:-(?:"
    + "|".join(w for w in _ONES if _ONES[w] < 10)
    + r"))?|"
    + "|".join(w for w in _ONES if w != "one")
    + r")(?![\w-])"
    + _UNIT,
    _I,
)
# Any other word before "percent" is an unreadable numeral.
_WORD_PCT = re.compile(
    r"(?<!\w)[^\W\d_]+(?:-[^\W\d_]+)*\s?(?:%|percent\b|per cent\b)", re.IGNORECASE
)
_PCT = re.compile(r"%|\bper ?cent\b", _I)
# Quantities and dates become private-use tokens; input private-use chars are dropped
# first, so input text can never forge one.
_Q, _D, _B, _IDX = chr(0xE000), chr(0xE001), chr(0xE002), 0xE100
_TOKEN = re.compile(
    "(?P<ph>["
    + _Q
    + _D
    + "])(?P<i>.)|(?P<b>"
    + _B
    + ")|(?P<w>(?<!\\w)[^\\W\\d_][\\w+#]*(?:[.\\-/][\\w+#]+)*)"
)
_DATE = re.compile(r"(\d{4})(?:-(\d{1,2}))?")
_OPEN_END = (9999, 12)
_SENT = re.compile(r"(?<=[.!?;])\s+|\n+")
# A sentence piece ending in one of these did not end the sentence ("Oct. 2024").
_ABBR_END = re.compile(
    r"\b(?:jan|feb|mar|apr|jun|jul|aug|sep|sept|oct|nov|dec|e\.g|i\.e|etc|inc|corp"
    r"|ltd|co|dr|mr|mrs|ms|st|vs|no)\.$",
    re.IGNORECASE,
)
_NOT = re.compile(r"n['\N{RIGHT SINGLE QUOTATION MARK}]t\b", re.IGNORECASE)
# Only contractions and possessives lose their apostrophe suffix; any other
# apostrophe is a quote mark and becomes a space, so quoted text stays checked.
_APOS = re.compile(
    r"(?<=\w)['\N{RIGHT SINGLE QUOTATION MARK}](?:s|re|ve|ll|d|m)\b", re.IGNORECASE
)
_WORD = re.compile(r"(?<!\w)[^\W\d_][\w+#]*(?:[.\-/][\w+#]+)*")
_PARTS = re.compile(r"[.\-/]")
_TECH_PARTS = re.compile(r"[-/]")
_STOP = frozenset((
    "a", "an", "the", "and", "or", "but", "of", "in", "on", "at", "for", "with",
    "as", "into", "over", "via", "per", "than", "then", "so", "also",
    "is", "was", "were", "be", "been", "being", "am", "are", "i", "me", "my", "we",
    "our", "us", "it", "its", "this", "that", "these", "those", "using", "while",
    "which", "who",
))  # fmt: skip
# Words a paraphrase may never drop from its source: negation, modality ("Proposed
# to reduce" is not "Reduced"), the passive "by" ("was mentored by"), direction
# ("to" / "from" vendors) and conditions ("only if ...").
_KEEP = frozenset((
    "not", "never", "no", "without", "none", "neither", "nor", "cannot", "nothing",
    "propose", "proposed", "proposing", "proposal", "plan", "planned", "planning",
    "aim", "aimed", "attempt", "attempted", "try", "tried", "help", "helped",
    "helping", "assist", "assisted", "intend", "intended", "hope", "hoped", "goal",
    "expect", "expected", "would", "could", "might", "should", "by", "to", "from",
    "if", "unless", "only", "except", "when", "whenever", "provided",
))  # fmt: skip
# Words that may appear capitalised mid-sentence in any letter.
_COMMON = frozenset((
    "i", "dear", "hiring", "manager", "team", "committee", "sincerely", "regards",
    "thanks", "january", "february", "march", "april", "may", "june", "july", "august",
    "september", "october", "november", "december", "monday", "tuesday", "wednesday",
    "thursday", "friday", "saturday", "sunday", "jan", "feb", "mar", "apr", "jun",
    "jul", "aug", "sep", "sept", "oct", "nov", "dec",
))  # fmt: skip
# ponytail: bounded tech list; share a vocabulary with scoring.py if it grows.
_TECH = frozenset((
    "python", "java", "javascript", "typescript", "go", "golang", "rust", "ruby",
    "php", "kotlin", "scala", "swift", "perl", "haskell", "elixir", "erlang",
    "clojure", "dart", "lua", "matlab", "c++", "c#", "sql", "nosql", "mysql",
    "postgresql", "postgres", "sqlite", "mongodb", "redis", "cassandra", "dynamodb",
    "kafka", "rabbitmq", "spark", "hadoop", "airflow", "bigquery", "aws", "azure",
    "gcp", "docker", "kubernetes", "k8s", "terraform", "ansible", "jenkins", "linux",
    "react", "angular", "vue", "svelte", "next.js", "node.js", "nodejs", "django",
    "flask", "fastapi", "graphql", "tensorflow", "pytorch", "keras", "pandas",
    "numpy", "scikit-learn", "opencv", "html", "css", "tailwind", "webgl", "figma",
    "tableau", "playwright", "selenium", "pytest", "jest",
))  # fmt: skip
# A single letter that names a language only when capitalised and on its own.
_TECH_CASED = frozenset(("C",))
_CLAUSE = re.compile(r"\s*[,;]\s*(?:and\s+|but\s+)?|\s+(?:and|but)\s+", re.IGNORECASE)
_VERB_CLASSES = {
    "<down>": (
        "cut", "cuts", "cutting", "reduce", "reduced", "reduces", "reducing",
        "decrease", "decreased", "decreasing", "lowered", "lowering", "dropped",
        "shrank", "shrunk", "trimmed", "slashed", "lessened", "minimized",
        "minimizing",
    ),
    "<up>": (
        "increase", "increased", "increases", "increasing", "raised", "raising",
        "boosted", "boosting", "grew", "grown", "growing", "expanded", "expanding",
        "maximized", "maximizing",
    ),
    "<build>": (
        "build", "builds", "built", "building", "create", "created", "creating",
        "develop", "developed", "developing", "implement", "implemented",
        "implementing", "wrote", "written", "writing",
    ),
}  # fmt: skip


@dataclass(frozen=True)
class Claim:
    kind: Kind
    text: str


def norm_name(s: str) -> str:
    """Casefold, NFKC, drop formatting punctuation but keep + and # (C++ != C) and
    punctuation between digits ("v1.2" != "v12")."""
    s = unicodedata.normalize("NFKC", s).casefold()
    return " ".join(re.sub(r"(?<!\d)[^\w\s+#]|[^\w\s+#](?!\d)", "", s).split())


def norm_term(s: str) -> str:
    """Like norm_name but keeps all symbols so Node.js != Node."""
    return " ".join(unicodedata.normalize("NFKC", s).casefold().split())


def norm_number(s: str) -> str:
    s = s.replace(",", "")
    whole, _, frac = s.partition(".")
    whole = whole.lstrip("0") or "0"
    frac = frac.rstrip("0")
    return f"{whole}.{frac}" if frac else whole


def _clean(t: str) -> str:
    """NFKC, ASCII digits, n't -> not, no apostrophes, no private-use chars, spaces."""
    t = unicodedata.normalize("NFKC", t)
    t = "".join(
        str(unicodedata.decimal(c))
        if not c.isascii() and c.isdecimal()
        else ""
        if unicodedata.category(c) == "Co"
        else c
        for c in t
    )
    t = t.replace("\N{FRACTION SLASH}", "/")
    t = _APOS.sub("", _NOT.sub(" not", t))
    return " ".join(
        t.replace("'", " ").replace("\N{RIGHT SINGLE QUOTATION MARK}", " ").split()
    )


def _quantity(m: re.Match[str], value: str) -> str:
    unit = "%" if m["pct"] else "x" if m["times"] else (m["scale"] or "").lower()
    qual = " ".join((m["qual"] or "").lower().split())
    qual = _QUAL_WORDS.get(qual, "")
    post = " baseline" if m["post"] else ""
    return (f"{qual} " if qual else "") + value + unit + post


def _atom(text: str) -> Span | None:
    """(earliest, latest) month a date atom can mean; None if the month is invalid."""
    m = _ATOM_PARTS.fullmatch(text.lower())
    if not m:
        return None
    y = int(m["y"])
    month = int(m["m"]) if m["m"] else _MONTH_NUM.get((m["mon"] or "")[:3])
    if month is None:
        return (y, 1), (y, 12)
    return ((y, month), (y, month)) if 1 <= month <= 12 else None


def _date_unit(a: str, b: str | None) -> Span | None:
    """Bounds a span must contain: (latest start, earliest end); None if invalid.

    Year-only endpoints are read leniently ("2023-2024" needs a span touching both
    years); an open end ("present") needs an open span. A reversed range is invalid.
    """
    start = _atom(a)
    end = start if b is None else (
        (_OPEN_END, _OPEN_END) if b.lower() in ("present", "now", "current")
        else _atom(b)
    )  # fmt: skip
    if start is None or end is None or start[0] > end[1]:
        return None
    return start[1], end[0]


DateMode = Literal["in", "start", "end"]


@dataclass(frozen=True)
class _When:
    """A prose date: "in" (span contains it), "start" or "end" (span begins or ends
    inside it, from "from X" / "until X"). ``bounds`` is None when invalid."""

    text: str
    mode: DateMode
    bounds: Span | None
    cover: Span | None = None  # earliest and latest month the words can mean

    def covers(self, other: "_When") -> bool:
        """Same direction and at least as wide ("in 2024" covers "in June 2024")."""
        a, b = self.cover, other.cover
        return (
            self.mode == other.mode
            and a is not None
            and b is not None
            and a[0] <= b[0]
            and b[1] <= a[1]
        )

    def fits(self, span: Span) -> bool:
        b = self.bounds
        if b is None:
            return False
        if self.mode == "in":
            return span[0] <= b[0] and b[1] <= span[1]
        edge = span[0] if self.mode == "start" else span[1]
        return b[0] <= edge <= b[1]


@dataclass(frozen=True)
class _Tok:
    kind: Literal["w", "q", "d"]
    val: str  # casefolded word, quantity, or date text
    cap: bool = False  # word written capitalised, not at the sentence start
    when: _When | None = field(default=None, compare=False)


@dataclass(frozen=True)
class _Sentence:
    dates: tuple[_When, ...]
    bad: tuple[str, ...]  # unreadable numerals
    clauses: tuple[tuple[_Tok, ...], ...]  # ordered tokens per clause

    @property
    def toks(self) -> tuple[_Tok, ...]:
        return tuple(t for c in self.clauses for t in c)


def analyse(text: str) -> _Sentence:
    """Read one sentence into clauses of ordered tokens.

    Year counts first, then ranges, then single dates, then quantities, so "2024-07"
    is not the quantity 7 and "managed 2024 engineers" is a count, not a year.
    Clauses split at commas, semicolons and "and".
    """
    t = _clean(text)
    dates: list[_When] = []
    qtys: list[str] = []

    def hold(kind: str, value: str) -> str:
        if kind == _Q:
            qtys.append(value)
            return f" {_Q}{chr(_IDX + len(qtys) - 1)} "
        return f" {_D}{chr(_IDX + len(dates) - 1)} "

    def take_count(m: re.Match[str]) -> str:
        w = m["w"].lower()
        if not w.endswith("s") or w.endswith("ss") or w in _STOP:
            return m.group()  # "from 2023 to 2024 building tools" stays a range
        return hold(_Q, m["a"]) + hold(_Q, "to " + m["b"])

    def when(text: str, mode: DateMode, bounds: Span | None, a: str, b: str) -> str:
        lo, hi = _atom(a), (_OPEN_END, _OPEN_END) if b == "present" else _atom(b)
        cover = (lo[0], hi[1]) if lo and hi else None
        dates.append(_When(text.lower(), mode, bounds, cover))
        return hold(_D, "")

    def take_range(m: re.Match[str]) -> str:
        b = "present" if m["b"].lower() in ("present", "now", "current") else m["b"]
        return when(m.group(), "in", _date_unit(m["a"], b), m["a"], b)

    def take_single(m: re.Match[str]) -> str:
        pre = (m["pre"] or "").lower()
        a = m["a"]
        if pre == "since":
            return when(m.group(), "in", _date_unit(a, "present"), a, "present")
        if pre in ("from", "until", "through"):
            mode: DateMode = "start" if pre == "from" else "end"
            return when(m.group(), mode, _atom(a), a, a)
        # A bare year is a date with a preposition, a month, or nothing after it
        # ("Worked at Acme, 2024"); before a word it is a count ("2024 engineers").
        after = m.string[m.end() :].lstrip()[:1]
        if pre or "-" in a or " " in a or after in ("", ",", ";", ")", "."):
            return when(a, "in", _date_unit(a, None), a, a)
        return m.group()

    def take_number(m: re.Match[str]) -> str:
        sign = (m["sign"] or "").replace("\N{MINUS SIGN}", "-")
        num = m["num"] if "/" in m["num"] else norm_number(m["num"])
        if m["num2"]:  # "20-30 engineers" is one range, not 30
            num += "-" + norm_number(m["num2"])
        num += m["plus"] or ""  # "100+" is a bound, not 100
        value = sign + (m["cur"] or "") + num + (m["suf"] or "").lower()
        return hold(_Q, _quantity(m, value))

    def take_word(m: re.Match[str]) -> str:
        tens, _, ones = m["w"].lower().partition("-")
        n = _TENS[tens] + _ONES[ones] if ones else _ONES.get(tens) or _TENS[tens]
        return hold(_Q, _quantity(m, str(n)))

    t = _YEAR_COUNT.sub(take_count, t)
    t = _BETWEEN.sub(take_range, t)
    t = _RANGE.sub(take_range, t)
    t = _SINGLE.sub(take_single, t)
    t = _NUMBER.sub(take_number, t)
    t = _NUM_WORD.sub(take_word, t)
    bad = _WORD_PCT.findall(t)
    t = _WORD_PCT.sub(" ", t)
    bad += _PCT.findall(t)  # a percent sign with no readable number before it
    t = _CLAUSE.sub(f" {_B} ", t)
    clauses: list[list[_Tok]] = [[]]
    first = True
    for m in _TOKEN.finditer(t):
        if m["b"]:
            clauses.append([])
        elif m["ph"]:
            i = ord(m["i"]) - _IDX
            if m["ph"] == _Q:
                clauses[-1].append(_Tok("q", qtys[i]))
            else:
                d = dates[i]
                clauses[-1].append(_Tok("d", d.text, when=d))
        else:
            w = m["w"]
            n = w.casefold()
            if n not in _STOP:
                clauses[-1].append(_Tok("w", n, cap=w[0].isupper() and not first))
            first = False
    # "by" before a quantity is plain ("cut by 30%"); elsewhere it marks the passive.
    kept = tuple(
        tuple(
            tok
            for i, tok in enumerate(c)
            if not (tok.val == "by" and i + 1 < len(c) and c[i + 1].kind == "q")
        )
        for c in clauses
    )
    # A clause with no words ("and in Feb 2022") qualifies the clause before it.
    merged: list[tuple[_Tok, ...]] = []
    for c in kept:
        if merged and not any(t.kind == "w" for t in c):
            merged[-1] += c
        elif c:
            merged.append(c)
    return _Sentence(tuple(dates), tuple(bad), tuple(merged))


def parse_date(value: str, *, is_end: bool) -> YM | None:
    v = value.strip().casefold()
    if is_end and v in ("present", "current", "now"):
        return _OPEN_END
    m = _DATE.fullmatch(v)
    if not m:
        return None
    month = int(m.group(2)) if m.group(2) else (12 if is_end else 1)
    return (int(m.group(1)), month) if 1 <= month <= 12 else None


def date_in_spans(value: str, spans: Sequence[Span], *, is_end: bool) -> bool:
    d = parse_date(value, is_end=is_end)
    return d is not None and any(lo <= d <= hi for lo, hi in spans)


_SUFFIXES = ("ing", "ed", "es", "er", "e", "s")


@lru_cache(maxsize=4096)
def _forms(w: str) -> frozenset[str]:
    """The word plus at most two stripped inflections ("handled" -> "handl").

    No truncation, so "production" and "product" stay different words.
    """
    out = {w}
    if w.isalpha():
        for _ in range(2):
            out |= {
                f[: -len(suf)]
                for f in out
                for suf in _SUFFIXES
                if f.endswith(suf) and len(f) - len(suf) >= 3
            }
    return frozenset(out)


_CANON = {w: cls for cls, words in _VERB_CLASSES.items() for w in words}


def _canon(w: str) -> str | None:
    """The verb class of ``w`` ("reduced" -> "<down>"), or None."""
    return _CANON.get(w)


def _alike(a: str, b: str) -> bool:
    """Same verb class, or a shared inflected form."""
    ca, cb = _canon(a), _canon(b)
    if ca or cb:
        return ca == cb
    return not _forms(a).isdisjoint(_forms(b))


def _full_words(texts: Iterable[str]) -> frozenset[str]:
    """Casefolded words and their compound parts, unstemmed (for names)."""
    out: set[str] = set()
    for t in texts:
        for w in _WORD.findall(_clean(t)):
            n = w.casefold()
            out |= {n, *(p for p in _PARTS.split(n) if p)}
    return frozenset(out)


def _in(word: str, full: frozenset[str]) -> bool:
    parts = [p for p in _PARTS.split(word) if p]
    return word in full or (len(parts) > 1 and all(p in full for p in parts))


def _text(v: object) -> str | None:
    if isinstance(v, bool) or not isinstance(v, (str, int, float)):
        return None
    return str(v)


def _span(entry: Entry) -> Span | None:
    lo, hi = _text(entry.get("start")), _text(entry.get("end"))
    a = parse_date(lo, is_end=False) if lo else None
    b = parse_date(hi, is_end=True) if hi else None
    a = a or (parse_date(hi, is_end=False) if hi else None)
    b = b or (parse_date(lo, is_end=True) if lo else None)
    return (a, b) if a and b else None


def norm_url(u: str) -> str | None:
    """Fold only scheme and host case; port, IPv6 brackets, path, query, fragment and
    trailing slash stay exact.

    None for a URL that does not parse, has no scheme or host, or carries
    credentials ("user@host"), so it can never equal a trusted URL.
    """
    try:
        p = urlsplit(u.strip())
        _ = p.port  # raises on an invalid port
    except ValueError:
        return None
    if not p.scheme or not p.hostname or "@" in p.netloc:
        return None
    q = f"?{p.query}" if p.query else ""
    f = f"#{p.fragment}" if p.fragment else ""
    return f"{p.scheme.lower()}://{p.netloc.lower()}{p.path}{q}{f}"


def _entries(obj: Entry, key: str) -> tuple[list[Entry], list[Claim]]:
    """Mapping entries under ``key`` plus shape claims for anything else."""
    v = obj.get(key)
    if v is None:
        return [], []
    if not isinstance(v, Sequence) or isinstance(v, str):
        return [], [Claim("shape", key)]
    good = [e for e in v if isinstance(e, Mapping)]
    return good, [Claim("shape", key)] * (len(v) - len(good))


def _free_text(v: object, key: str, out: list[Claim]) -> list[str]:
    """A string or a list of strings. Anything else is a shape claim; the string
    items of a mixed list are still returned so they get checked too."""
    if isinstance(v, str):
        return [v]
    if not isinstance(v, Sequence) or not all(isinstance(x, str) for x in v):
        out.append(Claim("shape", key))
    if isinstance(v, Sequence):  # still check the well-typed items
        return [x for x in v if isinstance(x, str)]
    return []


def _sentences(texts: Iterable[str]) -> Iterator[str]:
    for t in texts:
        merged: list[str] = []
        for piece in _SENT.split(unicodedata.normalize("NFKC", t)):
            if merged and _ABBR_END.search(merged[-1]):
                merged[-1] += " " + piece
            else:
                merged.append(piece)
        yield from (s.strip() for s in merged if s.strip())


@dataclass(frozen=True)
class _Fact:
    """One source sentence as ordered tokens."""

    toks: tuple[_Tok, ...]

    @property
    def nums(self) -> frozenset[str]:
        return frozenset(t.val for t in self.toks if t.kind == "q")


_NO_FACT = _Fact(())


@dataclass(frozen=True)
class _Rec:
    """One source record: identity fields, span, sentences, tech and URLs."""

    span: Span | None = None
    ids: Mapping[str, str] = field(default_factory=dict)
    aliases: frozenset[str] = frozenset()
    repo: str | None = None
    names: frozenset[str] = frozenset()  # full words of names + tech lists
    facts: tuple[_Fact, ...] = ()
    skills: frozenset[str] = frozenset()
    urls: frozenset[str] = frozenset()


def _strings(v: object) -> list[str]:
    """A source string or the strings of a source list; other shapes are ignored."""
    if isinstance(v, str):
        return [v]
    if isinstance(v, Sequence):
        return [x for x in v if isinstance(x, str)]
    return []


def _record(e: Entry, section: str) -> _Rec:
    id_keys = _ID_KEYS[section]
    texts = [s for k in sorted(_FACT_KEYS[section]) for s in _strings(e.get(k))]
    ids = {k: norm_name(t) for k in id_keys if isinstance(t := e.get(k), str)}
    aliases = frozenset(ids.values())
    if section == "education" and (gpa := _text(e.get("gpa"))) is not None:
        ids["gpa"] = gpa
        # GPA as a typed prose fact of this education record, either word order.
        verbs = "earned achieved maintained graduated"
        texts += [f"{verbs} gpa {gpa}", f"{verbs} {gpa} gpa"]
    repo = e.get("repo_full_name")
    repo = repo.strip() if isinstance(repo, str) and repo.strip() else None
    urls = _strings(e.get("url"))[:1]
    if repo:
        urls.append(f"https://github.com/{repo}")
    tech = [s for k in _SKILL_KEYS for s in _strings(e.get(k))]
    names = [s for k in id_keys for s in _strings(e.get(k))]
    return _Rec(
        span=_span(e),
        ids=ids,
        aliases=aliases,
        repo=repo,
        names=_full_words([*names, *tech]),
        # One fact per source clause, so separate clauses never recombine.
        facts=tuple(_Fact(c) for s in _sentences(texts) for c in analyse(s).clauses),
        skills=frozenset(norm_term(s) for s in tech),
        urls=frozenset(n for u in urls if (n := norm_url(u))),
    )


@dataclass(frozen=True)
class _Sources:
    exp: tuple[_Rec, ...]
    edu: tuple[_Rec, ...]
    projects: tuple[_Rec, ...]
    everything: tuple[_Rec, ...]
    skills: frozenset[str]
    corpus: frozenset[str]  # full words of every source text, for the name check


def build_sources(profile: Entry, projects: Sequence[Entry]) -> _Sources:
    exp_e = _entries(profile, "experience")[0]
    edu_e = _entries(profile, "education")[0]
    # Only manual profile rows are sources; repo-backed rows must arrive via projects.
    manual = [
        e
        for e in _entries(profile, "projects")[0]
        if e.get("source", "manual") == "manual" and e.get("repo_full_name") is None
    ]
    proj_e = [*manual, *(p for p in projects if isinstance(p, Mapping))]
    exp = tuple(_record(e, "experience") for e in exp_e)
    edu = tuple(_record(e, "education") for e in edu_e)
    proj = tuple(_record(e, "projects") for e in proj_e)
    # Profile skills (strings only): names usable in any top-level sentence. Other
    # profile keys are not read at all.
    profile_skills = _strings(profile.get("skills"))
    misc = _Rec(names=_full_words(profile_skills))
    skills = {norm_term(s) for s in profile_skills}.union(*(r.skills for r in proj))
    everything = (*exp, *edu, *proj, misc)
    contact = profile.get("contact")
    corpus = _full_words(
        _strings(list(contact.values())) if isinstance(contact, Mapping) else []
    ).union(
        *(r.names for r in everything),
        *({t.val for f in r.facts for t in f.toks} for r in everything),
    )
    return _Sources(exp, edu, proj, everything, frozenset(skills), corpus)


def _fact(e: Entry, key: str, out: list[Claim]) -> str | None:
    """Text of ``e[key]``; a present-but-unreadable value is a shape claim."""
    if e.get(key) is None:
        return None
    t = _text(e[key])
    if t is None:
        out.append(Claim("shape", key))
    return t


def _unknown_keys(e: Entry, section: str) -> list[Claim]:
    allowed = _ALLOWED[section] | _FREE_KEYS
    return [Claim("shape", f"{section}.{k}") for k in e if k not in allowed]


def _free(e: Entry, out: list[Claim]) -> list[str]:
    return [s for k, v in e.items() if k in _FREE_KEYS for s in _free_text(v, k, out)]


def _match(
    e: Entry,
    recs: Sequence[_Rec],
    keys: Sequence[tuple[str, Kind]],
    out: list[Claim],
) -> list[_Rec]:
    """Narrow ``recs`` to the records matching every identity field in ``e``."""
    cand = list(recs)
    for key, kind in keys:
        t = _fact(e, key, out)
        if t is None:
            continue
        hit = [r for r in cand if r.ids.get(key) == norm_name(t)]
        if not hit:
            out.append(Claim(kind, t))
        cand = hit or cand
    return cand


def _check_dates(e: Entry, rec: _Rec | None) -> list[Claim]:
    spans = [rec.span] if rec and rec.span else []
    out: list[Claim] = []
    pts: dict[str, YM | None] = {}
    for key, is_end in (("start", False), ("end", True)):
        t = _text(e.get(key))
        if t is None:
            continue
        pts[key] = parse_date(t, is_end=is_end)
        if not date_in_spans(t, spans, is_end=is_end):
            out.append(Claim("date", t))
    s, en = pts.get("start"), pts.get("end")
    if not out and s and en and not any(lo <= s <= en <= hi for lo, hi in spans):
        out.append(Claim("date", f"{e['start']}..{e['end']}"))
    return out


def _check_skills(
    values: object, skills: frozenset[str], key: str = "skills"
) -> list[Claim]:
    if values is None:
        return []
    if isinstance(values, str):
        values = [values]
    if not isinstance(values, Sequence):
        return [Claim("shape", key)]
    out: list[Claim] = []
    for s in values:
        if not isinstance(s, str):
            out.append(Claim("shape", key))
        elif norm_term(s) not in skills:
            out.append(Claim("skill", s))
    return out


def _same(g: _Tok, f: _Tok) -> bool:
    """Generated token ``g`` says the same as source token ``f``."""
    if g.kind != f.kind:
        return False
    if g.kind == "d":
        return g.when is not None and f.when is not None and g.when.covers(f.when)
    if g.kind != "w" or g.val == f.val:
        return g.val == f.val
    if g.cap and _canon(g.val) is None:  # a name: full match only
        return False
    return _alike(g.val, f.val)


def _named(g: _Tok, rec: _Rec) -> bool:
    """Word ``g`` is one of the record's own names or tech (may be added)."""
    if g.kind != "w":
        return False
    if g.cap:
        return _in(g.val, rec.names)
    return _in(g.val, rec.names) or any(_alike(g.val, n) for n in rec.names)


def _abridges(gen: Sequence[_Tok], fact: _Fact, rec: _Rec) -> bool:
    """``gen`` is an ordered abridgment of one source clause: same order; no
    negation, modality, passive "by", direction or condition dropped (before, between
    or after the matched words); and a bare count keeps the word it counts."""
    src = fact.toks
    dated = any(t.kind == "d" for t in src)
    j = 0
    counted: int | None = None  # source index right after a matched bare count
    techy = any(t.kind == "w" and _tech_in(t.val) for t in gen)
    for g in gen:
        # Tech words are authorised by the skills check, so they may move ("Python
        # tools" -> "tools with Python"); the linking "with" is allowed beside one.
        if g.kind == "w" and (_tech_in(g.val) or (techy and g.val == "with")):
            continue
        if g.kind == "d" and not dated:
            continue  # checked against the record span instead
        # "5 interns" must be "5 interns" in the source, not "5 teams of interns".
        if (
            counted is not None
            and g.kind == "w"
            and not _named(g, rec)
            and (counted >= len(src) or not _same(g, src[counted]))
        ):
            return False
        counted = None
        k = j
        while k < len(src) and not _same(g, src[k]):
            if src[k].kind == "w" and src[k].val in _KEEP:
                k = len(src)  # never skip over these
            k += 1
        if k < len(src):
            j = k + 1
            if g.kind == "q" and g.val[-1:].isdigit():
                counted = j
        elif not _named(g, rec):
            return False
    return not any(t.kind == "w" and t.val in _KEEP for t in src[j:])


def _words_only(f: _Fact) -> _Fact:
    return _Fact(tuple(t for t in f.toks if t.kind == "w"))


def _tech_in(word: str) -> list[str]:
    """Tech names in one word: the word itself or a part ("Java-based", "Python/Go")."""
    if word in _TECH_CASED or word.casefold() in _TECH:
        return [word]
    parts = _TECH_PARTS.split(word)
    return [p for p in parts if p.casefold() in _TECH or p in _TECH_CASED]


def _clause_dates(clause: Sequence[_Tok], support: Sequence[_Rec]) -> list[Claim]:
    """Every date of a clause must fit ONE record that supports that clause."""
    whens = [t.when for t in clause if t.kind == "d" and t.when is not None]
    if not whens:
        return []
    fits = [[r.span is not None and w.fits(r.span) for w in whens] for r in support]
    best = max(fits, key=sum, default=[False] * len(whens))
    return [Claim("date", w.text) for w, ok in zip(whens, best, strict=True) if not ok]


def _foreign_count(clause: Sequence[_Tok], src: _Sources) -> bool:
    """A bare count ("90 surgeons") whose counted noun is nowhere in the sources, so
    the number is not the only untraceable part."""
    return any(
        a.kind == "q"
        and a.val[-1:].isdigit()
        and b.kind == "w"
        and not _in(b.val, src.corpus)
        for a, b in pairwise(clause)
    )


def _check_sentence(
    text: str, recs: Sequence[_Rec], src: _Sources, skills: frozenset[str]
) -> list[Claim]:
    s = analyse(text)
    pairs = [(r, f) for r in recs for f in (r.facts or (_NO_FACT,))]
    out = [Claim("number", b) for b in s.bad]
    loose: list[tuple[_Tok, ...]] = []  # clauses with no claim of their own yet
    for clause in s.clauses:
        words = [t for t in clause if t.kind == "w"]
        w_ok = [(r, f) for r, f in pairs if _abridges(words, _words_only(f), r)]
        full = [r for r, f in w_ok if _abridges(clause, f, r)]
        support = full or [r for r, _ in w_ok] or list(recs)
        out += _clause_dates(clause, support)
        if full:
            continue
        qtys = [t.val for t in clause if t.kind == "q"]
        missing = [q for q in qtys if not any(q in f.nums for _, f in w_ok)]
        out += [Claim("number", q) for q in missing]
        if not missing or (not w_ok and _foreign_count(clause, src)):
            loose.append(clause)
    raw = _clean(text)
    named: set[str] = set()  # words that already have their own claim
    for m in _WORD.finditer(raw):
        w, n = m.group(), m.group().casefold()
        if tech := _tech_in(w):
            bad = [t for t in tech if norm_term(t) not in skills]
            out += [Claim("skill", t) for t in bad]
            named |= {n} if bad else set()
        elif (
            w[0].isupper()
            and raw[: m.start()].rstrip()[-1:] not in ("", ".", "!", "?", ":")
            and n not in _COMMON
            and not _in(n, src.corpus)
        ):
            out.append(Claim("entity", w))
            named.add(n)
    # An unsupported clause with no claim of its own is reported as prose.
    if any(not any(t.val in named for t in c) for c in loose):
        out.append(Claim("prose", text))
    return out


def _check_prose(
    texts: Sequence[str],
    recs: Sequence[_Rec],
    src: _Sources,
    skills: frozenset[str],
) -> list[Claim]:
    return [c for s in _sentences(texts) for c in _check_sentence(s, recs, src, skills)]


def _best_row(
    e: Entry,
    cand: Sequence[_Rec],
    free: Sequence[str],
    src: _Sources,
    *,
    project: bool,
) -> list[Claim]:
    """Claims of the single candidate record that explains the most of this row."""
    link = _text(e.get("url")) if project else None

    def claims(r: _Rec | None) -> list[Claim]:
        out = _check_dates(e, r)
        if link is not None and (r is None or norm_url(link) not in r.urls):
            out.append(Claim("project", link))
        # A project row may only name its own project's tech.
        skills = (r.skills if r else frozenset()) if project else src.skills
        if project:
            for key in _SKILL_KEYS:
                out += _check_skills(e.get(key), skills, key)
        return out + _check_prose(free, [r] if r else [], src, skills)

    return min((claims(r) for r in cand), key=len, default=claims(None))


def _check_experience(e: Entry, src: _Sources) -> list[Claim]:
    out = _unknown_keys(e, "experience")
    cand = _match(e, src.exp, (("employer", "employer"), ("title", "title")), out)
    for key in ("start", "end"):
        _fact(e, key, out)
    for key in _SKILL_KEYS:
        out += _check_skills(e.get(key), src.skills, key)
    free = _free(e, out)
    return out + _best_row(e, cand, free, src, project=False)


def _same_gpa(a: str, b: str) -> bool:
    try:
        return Decimal(a) == Decimal(b)
    except InvalidOperation:
        return norm_term(a) == norm_term(b)


def _check_education(e: Entry, src: _Sources) -> list[Claim]:
    out = _unknown_keys(e, "education")
    keys: tuple[tuple[str, Kind], ...] = (
        ("school", "education"), ("degree", "education"), ("field", "education"),
    )  # fmt: skip
    cand = _match(e, src.edu, keys, out)
    if (gpa := _fact(e, "gpa", out)) is not None:
        hit = [r for r in cand if _same_gpa(r.ids.get("gpa", ""), gpa)]
        if not hit:
            out.append(Claim("education", gpa))
        cand = hit or cand
    for key in ("start", "end"):
        _fact(e, key, out)
    free = _free(e, out)
    return out + _best_row(e, cand, free, src, project=False)


def _check_project(e: Entry, src: _Sources) -> list[Claim]:
    out = _unknown_keys(e, "projects")
    cand = list(src.projects)
    named = False
    # Every alias must resolve to the same authorised project; a repo id must equal
    # the source repo exactly, a title or name may be any of the project's names.
    for key in _ID_KEYS["projects"]:
        t = _fact(e, key, out)
        if t is None:
            continue
        named = True
        if key == "repo_full_name":
            hit = [r for r in cand if r.repo == t.strip()]
        else:
            hit = [r for r in cand if norm_name(t) in r.aliases]
        if not hit:
            out.append(Claim("project", t))
        cand = hit or cand
    if not named:
        out.append(Claim("shape", "projects"))
    for key in ("start", "end", "url"):
        _fact(e, key, out)
    free = _free(e, out)
    return out + _best_row(e, cand, free, src, project=True)


def _same_contact(value: str, trusted: str) -> bool:
    if "://" in value or "://" in trusted:
        a = norm_url(value)
        return a is not None and a == norm_url(trusted)
    return norm_term(value) == norm_term(trusted)


def _check_contact(v: object, profile: Entry) -> list[Claim]:
    if v is None:
        return []
    if not isinstance(v, Mapping):
        return [Claim("shape", "contact")]
    trusted = profile.get("contact")
    trusted = trusted if isinstance(trusted, Mapping) else {}
    out: list[Claim] = []
    for k, x in v.items():
        t, ref = _text(x), _text(trusted.get(k))
        if t is None:
            out.append(Claim("shape", "contact"))
        elif ref is None or not _same_contact(t, ref):
            out.append(Claim("contact", t))
    return out


def check_no_fabrication(
    content: Entry, *, profile: Entry, projects: Sequence[Entry]
) -> list[Claim]:
    """Return every claim in ``content`` not traceable to profile/projects."""
    src = build_sources(profile, projects)
    out: list[Claim] = []
    for key, check in (
        ("education", _check_education),
        ("experience", _check_experience),
        ("projects", _check_project),
    ):
        entries, bad = _entries(content, key)
        out += bad
        for e in entries:
            out += check(e, src)
    out += _check_skills(content.get("skills"), src.skills)
    out += _check_contact(content.get("contact"), profile)
    texts: list[str] = []
    for k, v in content.items():
        if k not in _SECTIONS and k != "contact":
            texts += _free_text(v, k, out)
    out += _check_prose(texts, src.everything, src, src.skills)
    # One claim per untraceable fact: "Rust" in a bullet and in skills is one claim.
    first: dict[tuple[str, str], Claim] = {}
    for c in out:
        first.setdefault((c.kind, norm_term(c.text)), c)
    return list(first.values())
