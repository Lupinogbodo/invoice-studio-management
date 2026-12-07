import type { VercelRequest, VercelResponse } from "@vercel/node";
import { handleAuth } from "../_lib/app";
import { buildCtx, safe, send, toReq } from "../_lib/vercel";

export default safe(async (req: VercelRequest, res: VercelResponse) => {
  const action = String(req.query.action ?? "");
  send(res, await handleAuth(await buildCtx(), action, toReq(req)));
});
