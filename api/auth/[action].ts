import type { VercelRequest, VercelResponse } from "@vercel/node";
import { handleAuth } from "../../server/app.js";
import { buildCtx, safe, send, toReq } from "../../server/vercel.js";

export default safe(async (req: VercelRequest, res: VercelResponse) => {
  const action = String(req.query.action ?? "");
  send(res, await handleAuth(await buildCtx(), action, toReq(req)));
});
