async function readBody(request) {
  const ctype = request.headers.get("content-type") || "";
  if (ctype.includes("application/json")) return (await request.json().catch(() => ({}))) || {};
  const form = await request.formData().catch(() => null);
  if (!form) return {};
  const out = {};
  for (const [k, v] of form.entries()) {
    if (k === "addressed_to" || k === "options") (out[k] = out[k] || []).push(v);
    else out[k] = v;
  }
  return out;
}

