const ALG = { name: "ECDSA", namedCurve: "P-256" };
const b64 = data => btoa(String.fromCharCode(...new Uint8Array(data)))
  .replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
const b64json = value => b64(new TextEncoder().encode(JSON.stringify(value)));

/** The key pair that identifies this server to push services, made on first use. */
export async function vapid(db) {
  const read = () => db.prepare("SELECT value FROM config WHERE name = 'vapid'").first("value");
  let saved = await read();
  if (!saved) {
    const pair = await crypto.subtle.generateKey(ALG, true, ["sign", "verify"]);
    const made = {
      publicKey: b64(await crypto.subtle.exportKey("raw", pair.publicKey)),
      privateKey: await crypto.subtle.exportKey("jwk", pair.privateKey),
    };
    await db.prepare("INSERT OR IGNORE INTO config VALUES ('vapid', ?)").bind(JSON.stringify(made)).run();
    saved = await read();
  }
  return JSON.parse(saved);
}

/** Sends an empty push: the wording lives in sw.js, so push services learn nothing. */
export async function sendPush({ endpoint, origin }, { publicKey, privateKey }) {
  const claims = { aud: new URL(endpoint).origin, exp: Math.floor(Date.now() / 1000) + 3600, sub: origin };
  const unsigned = `${b64json({ typ: "JWT", alg: "ES256" })}.${b64json(claims)}`;
  const key = await crypto.subtle.importKey("jwk", privateKey, ALG, false, ["sign"]);
  const signature = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, new TextEncoder().encode(unsigned));
  return fetch(endpoint, {
    method: "POST",
    headers: { Authorization: `vapid t=${unsigned}.${b64(signature)}, k=${publicKey}`, TTL: "300", Urgency: "high" },
  });
}
