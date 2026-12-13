import { withDevice } from "../../../../../lib/agent-route";
import { makeSessionHandler } from "../../../../../lib/session-route";

export const POST = withDevice({}, makeSessionHandler());
