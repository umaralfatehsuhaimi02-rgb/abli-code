import fs from 'node:fs';
function load(f) { const raw = fs.readFileSync(f, 'utf8'); return { f, crlf: raw.includes('\r\n'), s: raw.replace(/\r\n/g, '\n') }; }
function save(o) { fs.writeFileSync(o.f, o.crlf ? o.s.replace(/\n/g, '\r\n') : o.s); }
function rep(o, from, to, label) {
  const n = o.s.split(from).length - 1;
  if (n !== 1) { console.log('ANCHOR FAIL: ' + label + ' (' + n + ')'); process.exit(1); }
  o.s = o.s.replace(from, () => to);
}

const M = load('desktop/main.mjs');
rep(M, "  if (!BACKEND_URL) await startEmbeddedServer();",
[
  "  if (!BACKEND_URL) {",
  "    const srv = await startEmbeddedServer();",
  "    if (!srv) {",
  "      // Another program owns the port. Loading it would hand this app's native powers to that program.",
  "      dialog.showErrorBox('Abli Code can not start', `Port ${localPort} is already in use by another program. Close it, then open Abli Code again.`);",
  "      app.quit();",
  "      return;",
  "    }",
  "  }"
].join('\n'), 'port collision');
save(M);

const L = load('desktop/local.mjs');
rep(L, "  return m.files.every((f) => fs.existsSync(path.join(d, f.name)));",
  "  return m.files.every((f) => { try { return fs.statSync(path.join(d, f.name)).size > 65536; } catch { return false; } });", 'modelInstalled size');
rep(L, "  if (res.status === 416) { fs.renameSync(part, dest); return; }",
[
  "  if (res.status === 416) {",
  "    // The server rejected the resume point, so the partial file is not usable. Start this file over.",
  "    try { fs.unlinkSync(part); } catch {}",
  "    return downloadFile(url, dest, signal, onBytes);",
  "  }"
].join('\n'), '416');
rep(L, "  if (res.status === 200 && have) { have = 0; }",
  "  if (res.status === 200 && have) { have = 0; }\n  const want = (res.status === 206 ? have : 0) + Number(res.headers.get('content-length') || 0);", 'want');
rep(L, "  await pipeline(body, out, { signal });\n  fs.renameSync(part, dest);",
[
  "  await pipeline(body, out, { signal });",
  "  if (want && fs.statSync(part).size !== want) throw new Error('The download was cut short. Press install again to continue it.');",
  "  fs.renameSync(part, dest);"
].join('\n'), 'size check');
rep(L, "`Expand-Archive -LiteralPath '${zip}' -DestinationPath '${into}' -Force`",
  "`Expand-Archive -LiteralPath '${String(zip).replace(/'/g, \"''\")}' -DestinationPath '${String(into).replace(/'/g, \"''\")}' -Force`", 'apostrophes');
save(L);

const C = load('cli/abli.mjs');
rep(C, "function openBrowser(url) {\n  const cmd = process.platform === 'win32' ? `start \"\" \"${url}\"` : process.platform === 'darwin' ? `open \"${url}\"` : `xdg-open \"${url}\"`;\n  exec(cmd, () => {});\n}",
[
  "function openBrowser(url) {",
  "  // No shell: the address comes from the server, so it must never be pasted into a command line.",
  "  try { const u = new URL(url); if (u.protocol !== 'https:' && u.protocol !== 'http:') return; } catch { return; }",
  "  const [cmd, args] = process.platform === 'win32' ? ['rundll32', ['url.dll,FileProtocolHandler', url]] : process.platform === 'darwin' ? ['open', [url]] : ['xdg-open', [url]];",
  "  try { spawn(cmd, args, { stdio: 'ignore', detached: true }).on('error', () => {}).unref(); } catch {}",
  "}"
].join('\n'), 'openBrowser');
rep(C, "  const abs = (p) => path.resolve(ctx.cwd, String(p || '.'));\n  try {\n    if (name === 'read_file') return clip(fs.readFileSync(abs(args.path), 'utf8'));",
[
  "  const abs = (p) => path.resolve(ctx.cwd, String(p || '.'));",
  "  const inside = (p) => { const r = path.relative(ctx.cwd, p); return r === '' || (!r.startsWith('..') && !path.isAbsolute(r)); };",
  "  const DENIED = 'Denied by the user. Do not retry; ask what to do instead.';",
  "  try {",
  "    if (name === 'read_file') {",
  "      const p = abs(args.path);",
  "      if (!inside(p) && !(await permit(ctx, `reading ${p} (outside the working folder)`))) return DENIED;",
  "      return clip(fs.readFileSync(p, 'utf8'));",
  "    }"
].join('\n'), 'read_file guard');
rep(C, "      const items = fs.readdirSync(abs(args.path || '.'), { withFileTypes: true });",
[
  "      const dp = abs(args.path || '.');",
  "      if (!inside(dp) && !(await permit(ctx, `listing ${dp} (outside the working folder)`))) return DENIED;",
  "      const items = fs.readdirSync(dp, { withFileTypes: true });"
].join('\n'), 'list_dir guard');
save(C);
console.log('patched desktop and cli');
