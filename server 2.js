import http from 'node:http';
import { readFileSync } from 'node:fs';
import { TikTokLiveConnection, WebcastEvent, ControlEvent } from 'tiktok-live-connector';

const usuario = process.env.TIKTOK_USER;
const pagina = readFileSync(new URL('./index.html', import.meta.url));
// nomes dos presentes que viram bomba, separados por vírgula
const bombas = (process.env.BOMBAS || 'TikTok').toLowerCase().split(',').map(s => s.trim());
const telas = new Set();
let status = usuario ? 'Conectando…' : 'Falta configurar TIKTOK_USER';
const enviar = d => telas.forEach(r => r.write(`data: ${JSON.stringify(d)}\n\n`));
const avisar = s => { status = s; console.log(s); enviar({ status }); };

http.createServer((req, res) => {
  if (req.url === '/eventos') {
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' });
    res.write(`data: ${JSON.stringify({ status })}\n\n`);
    telas.add(res);
    req.on('close', () => telas.delete(res));
    return;
  }
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
  res.end(pagina);
}).listen(process.env.PORT || 3000);

// mantém a conexão do navegador aberta
setInterval(() => enviar({ ping: 1 }), 20000);

if (usuario) {
  // processInitialData false: não conta presentes antigos ao reconectar
  const live = new TikTokLiveConnection(usuario, { processInitialData: false });
  let curtidas = 0;

  live.on(WebcastEvent.GIFT, d => {
    // presentes em sequência (como rosa) só contam quando a sequência termina
    if (d.gift?.type === 1 && !d.repeatEnd) return;
    const moedas = (d.gift?.diamondCount || 1) * (d.repeatCount || 1);
    const t = `🎁 ${d.user?.nickname || 'Alguém'}`;
    console.log('Presente:', d.gift?.name);
    if (bombas.includes(d.gift?.name?.toLowerCase())) enviar({ b: Math.min(moedas, 30), t });
    else enviar({ n: Math.min(moedas * 10, 500), t });
  });
  live.on(WebcastEvent.LIKE, d => {
    curtidas += Number(d.count) || 0;
    const blocos = Math.floor(curtidas / 100);
    if (blocos) { curtidas %= 100; enviar({ n: blocos * 5, t: '❤️ Curtidas' }); }
  });
  live.on(WebcastEvent.CHAT, d => enviar({ c: String(d.content || '').slice(0, 120), u: d.user?.nickname || 'amigo' }));
  live.on(WebcastEvent.FOLLOW, d => enviar({ n: 5, t: `➕ ${d.user?.nickname || 'Novo seguidor'}` }));
  live.on(ControlEvent.ERROR, e => console.log(e.info, e.exception?.message));

  const conectar = () => live.connect()
    .then(() => avisar('🟢 Live conectada'))
    .catch(e => { console.log(e.message); avisar('🔴 Esperando a live começar'); setTimeout(conectar, 30000); });
  live.on(ControlEvent.DISCONNECTED, () => { avisar('🔴 Live desconectada'); setTimeout(conectar, 30000); });
  conectar();
}
