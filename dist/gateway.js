// Validate the original spelling, before WHATWG URL normalization can hide a
// supplied port, encoded dot, credentials, path, or user-visible lookalike.
const LABEL="[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?";
const GATEWAY=new RegExp("^https://("+LABEL+")\\.("+LABEL+")\\.ts\\.net/?$","i");

export function normalizeGateway(value) {
  if(typeof value!=="string")return null;
  const trimmed=value.trim();
  const match=GATEWAY.exec(trimmed);
  if(!match)return null;
  const origin="https://"+match[1].toLowerCase()+"."+match[2].toLowerCase()+".ts.net";
  return {origin,href:origin+"/",host:origin.slice("https://".length)};
}
