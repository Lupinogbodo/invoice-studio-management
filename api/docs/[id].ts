import type { VercelRequest, VercelResponse } from "@vercel/node";
import { handleDocs } from "../_lib/app";
import { buildCtx, safe, send, toReq } from "../_lib/vercel";

export default safe(async (req: VercelRequest, res: VercelResponse) => {
  send(res, await handleDocs(await buildCtx(), toReq(req), String(req.query.id ?? "")));
});
