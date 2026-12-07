import type { VercelRequest, VercelResponse } from "@vercel/node";
import { handleDocs } from "../../server/app.js";
import { buildCtx, safe, send, toReq } from "../../server/vercel.js";

export default safe(async (req: VercelRequest, res: VercelResponse) => {
  send(res, await handleDocs(await buildCtx(), toReq(req), String(req.query.id ?? "")));
});
