// Editor do mapa para o computador. Grava os mesmos avisos que o aplicativo (Grupo.kt e Central.kt): ao mudar um, mudar o outro.
import * as maplibre from './libs/maplibre-gl.js';
import { initializeApp, getAuth, signInAnonymously, connectAuthEmulator, getFirestore, collection, doc, onSnapshot, writeBatch, connectFirestoreEmulator } from './libs/banco.js';

const HORA = 3600e3, AMBOS = -2, SEM_SENTIDO = -1, MAO_DUPLA = 1;
const tipo = (nome, figura, grupo, validade, mais) => ({ nome, figura, grupo, validade, ...mais });
const placa = { limite: true, fiscaliza: true };
// Na mesma ordem do enum Tipo: o número na base é a posição.
const TIPOS = {
  RADAR: tipo('Radar', '📷', 'radares', 0, placa),
  SEMAFORO: tipo('Radar em semáforo', '🚦', 'radares', 0, placa),
  LOMBADA: tipo('Lombada', '', 'lombadas', 0, { elevacao: true }),
  FAIXA_ELEVADA: tipo('Faixa elevada', '', 'lombadas', 0, { elevacao: true }),
  PEDAGIO: tipo('Pedágio free flow', '💳', 'pedagios', 0, { limite: true }),
  PRACA: tipo('Praça de pedágio', '💵', 'pedagios', 0),
  POLICIA: tipo('Polícia', '🚓', 'temporarios', 2 * HORA),
  POLICIA_OCULTA: tipo('Polícia oculta', '🕵️', 'temporarios', 2 * HORA),
  RADAR_MOVEL: tipo('Radar móvel', '👮', 'temporarios', 4 * HORA, placa),
  ACIDENTE: tipo('Acidente', '💥', 'temporarios', 2 * HORA),
  OBRA: tipo('Obra na pista', '🚧', 'temporarios', 7 * 24 * HORA),
  BURACO: tipo('Buraco', '🕳️', 'temporarios', 15 * 24 * HORA),
  ANIMAL: tipo('Animal na pista', '🐄', 'temporarios', HORA),
};
const NOMES = Object.keys(TIPOS);
const VELOCIDADES = [30, 40, 50, 60, 70, 80, 90, 100, 110, 120];
const CAMPOS = ['tipo', 'lat', 'lon', 'limite', 'sentido', 'valor'];
const LETRAS = /^[ABCDEFGHJKMNPQRSTUVWXYZ2-9]{12}$/;
const ZOOM = 9, ZOOM_LOMBADAS = 13;

const $ = id => document.getElementById(id);
maplibre.setWorkerUrl(new URL('./libs/maplibre-gl-worker.js', import.meta.url).href);
const testar = location.hostname === 'localhost' && new URLSearchParams(location.search).get('testar');

// ---- Contas no mapa

const rad = g => g * Math.PI / 180;
/** Direção de um lugar a outro, em graus, com o norte no zero. Serve para distâncias de rua. */
const rumo = (a, b) => (Math.atan2((b.lon - a.lon) * Math.cos(rad(a.lat)), b.lat - a.lat) * 180 / Math.PI + 360) % 360;
const inteiro = g => Math.round(g) % 360;
const direcao = g => ['norte', 'nordeste', 'leste', 'sudeste', 'sul', 'sudoeste', 'oeste', 'noroeste'][Math.floor((g + 22.5) / 45) % 8];
const elevacao = p => !!TIPOS[p.tipo].elevacao;
const maoDupla = p => elevacao(p) && p.sentido >= 0 && p.valor === MAO_DUPLA;
const igual = (a, b) => CAMPOS.every(c => a[c] === b[c]);

// ---- Pontos: os da base e os do grupo, que valem no lugar deles

const base = new Map();
let avisos = new Map();
const vale = (a, agora) => !a.apagado && (!TIPOS[a.tipo].validade || agora - a.visto < TIPOS[a.tipo].validade);
const mostrar = { radares: true, lombadas: true, pedagios: true, temporarios: true, excluidos: false };

async function lerBase() {
  const r = await fetch('base.txt');
  if (!r.ok) throw Error('base ' + r.status);
  for (const linha of (await r.text()).split('\n')) {
    if (!linha || linha[0] === '#') continue;
    const [id, t, lat, lon, limite, sentido, valor] = linha.split(',');
    base.set(id, { id, tipo: NOMES[t], lat: +lat, lon: +lon, limite: +limite, sentido: +sentido, valor: +valor });
  }
}

function visiveis() {
  const zoom = mapa.getZoom(), agora = Date.now(), achados = [];
  if (zoom < ZOOM) return achados;
  const v = mapa.getBounds(), o = v.getWest(), l = v.getEast(), s = v.getSouth(), n = v.getNorth();
  const ver = (p, apagado) => {
    if (p.lon < o || p.lon > l || p.lat < s || p.lat > n || p.id === atual?.id || (elevacao(p) && zoom < ZOOM_LOMBADAS)) return;
    if (apagado ? mostrar.excluidos : mostrar[TIPOS[p.tipo].grupo]) achados.push([p, apagado]);
  };
  for (const p of base.values()) if (!avisos.has(p.id)) ver(p, false);
  for (const a of avisos.values()) if (a.apagado || vale(a, agora)) ver(a, a.apagado);
  return achados;
}

// ---- Desenhos, iguais aos do celular

function desenhar(p, apagado) {
  const E = 2, l = 34 * E, c = document.createElement('canvas'); c.width = c.height = l; c.style.width = c.style.height = '34px';
  const g = c.getContext('2d'), m = l / 2, t = TIPOS[p.tipo];
  if (apagado) g.globalAlpha = .5;
  const forma = (cor, pontos) => { g.fillStyle = cor; g.beginPath(); pontos.forEach(([x, y]) => g.lineTo(m + m * x, m + m * y)); g.fill(); };
  const bola = (cor, r) => { g.fillStyle = cor; g.beginPath(); g.arc(m, m, m * r, 0, 7); g.fill(); };
  if (t.elevacao) {
    forma('#ffc21a', [[0, -1], [1, 0], [0, 1], [-1, 0]]);
    if (p.tipo === 'FAIXA_ELEVADA') {
      forma('#111', [[-.68, .22], [-.46, -.02], [.46, -.02], [.68, .22]]);
      for (let n = -2; n <= 2; n++) g.fillRect(m + m * (n * .19 - .055), m - m * .38, m * .11, m * .28);
    } else {
      g.fillStyle = '#111'; g.beginPath(); g.moveTo(m - m * .62, m + m * .2);
      g.bezierCurveTo(m - m * .25, m + m * .2, m - m * .3, m - m * .3, m, m - m * .3);
      g.bezierCurveTo(m + m * .3, m - m * .3, m + m * .25, m + m * .2, m + m * .62, m + m * .2); g.fill();
    }
  } else {
    const numero = p.limite > 0 && t.fiscaliza;
    bola(numero ? '#e02b2b' : '#1b2733', 1); bola(numero ? '#fff' : '#f3f6f8', numero ? .78 : .88);
    g.fillStyle = '#111'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = `${numero ? 'bold ' : ''}${l * (!numero ? .5 : p.limite > 99 ? .36 : .44)}px Roboto,system-ui,sans-serif`;
    g.fillText(numero ? p.limite : t.figura, m, m + E);
  }
  if (apagado) { g.globalAlpha = 1; g.strokeStyle = '#c62828'; g.lineWidth = 4 * E; g.beginPath(); g.moveTo(4 * E, 4 * E); g.lineTo(l - 4 * E, l - 4 * E); g.moveTo(l - 4 * E, 4 * E); g.lineTo(4 * E, l - 4 * E); g.stroke(); }
  return c;
}

/** Uma seta fina que sai da figura, para onde vai o carro. Na rua de mão dupla, uma de cada lado. */
function desenharSeta(dupla) {
  const l = 124, c = document.createElement('canvas'); c.width = c.height = l; c.style.width = c.style.height = '62px';
  const g = c.getContext('2d'); g.lineCap = g.lineJoin = 'round'; g.translate(l / 2, l / 2);
  for (let n = 0; n < (dupla ? 2 : 1); n++, g.rotate(Math.PI)) for (const [cor, largura] of [['#fff', 11], [dupla ? '#8a5f00' : '#d32626', 5.5]]) {
    g.strokeStyle = cor; g.lineWidth = largura;
    g.beginPath(); g.moveTo(0, -28); g.lineTo(0, -56); g.moveTo(-10, -45); g.lineTo(0, -56); g.lineTo(10, -45); g.stroke();
  }
  return c;
}

const figuras = new Set();
function figura(p, apagado) {
  const nome = `${p.tipo}-${TIPOS[p.tipo].fiscaliza ? p.limite : 0}${apagado ? '-x' : ''}`;
  if (!figuras.has(nome)) {
    figuras.add(nome); const c = desenhar(p, apagado);
    mapa.addImage(nome, c.getContext('2d').getImageData(0, 0, c.width, c.height), { pixelRatio: 2 });
  }
  return nome;
}

// ---- Mapa

const lembrado = JSON.parse(localStorage.getItem('lugar') || 'null');
const mapa = new maplibre.Map({
  container: 'mapa', style: 'https://tiles.openfreemap.org/styles/liberty', center: lembrado?.centro ?? [-47.9, -15.8], zoom: lembrado?.zoom ?? 4,
  dragRotate: false, pitchWithRotate: false, touchPitch: false, attributionControl: { compact: false, customAttribution: 'Radares e km: DER-SP (CC BY 4.0), adaptado' },
});
mapa.touchZoomRotate.disableRotation(); mapa.keyboard.disableRotation();
mapa.addControl(new maplibre.NavigationControl({ showCompass: false }), 'top-left');
mapa.addControl(new maplibre.GeolocateControl({}), 'top-left');
mapa.addControl(new maplibre.ScaleControl({}), 'bottom-left');

let pronto = false, naTela = new Map(), mirar = null;   // mirar: o que fazer com o próximo clique no mapa
function pintar() {
  if (!pronto) return;
  naTela = new Map();
  const features = visiveis().map(([p, apagado]) => {
    naTela.set(p.id, p);
    return { type: 'Feature', geometry: { type: 'Point', coordinates: [p.lon, p.lat] }, properties: { id: p.id, figura: figura(p, apagado),
      seta: p.sentido < 0 || apagado ? '' : maoDupla(p) ? 'seta-dupla' : 'seta', sentido: Math.max(p.sentido, 0), ordem: elevacao(p) ? 0 : 1 } };
  });
  mapa.getSource('pontos').setData({ type: 'FeatureCollection', features });
  dica();
}

function dica() {
  const z = mapa.getZoom();
  $('dica').textContent = !base.size ? 'Carregando os pontos…' : mirar ? mirar.dica : atual ? '' : z < ZOOM ? 'Aproxime ou busque uma cidade para ver os pontos' : z < ZOOM_LOMBADAS && mostrar.lombadas ? 'Aproxime mais para ver as lombadas' : '';
}

function mirarPara(texto, fazer) {
  mirar = fazer && { dica: texto, fazer };
  $('mapa').classList.toggle('mirando', !!mirar);
  $('novo').textContent = mirar && !atual ? 'Cancelar' : 'Novo ponto';
  dica();
}

mapa.on('load', () => {
  for (const [nome, dupla] of [['seta', false], ['seta-dupla', true]]) {
    const c = desenharSeta(dupla); mapa.addImage(nome, c.getContext('2d').getImageData(0, 0, c.width, c.height), { pixelRatio: 2 });
  }
  for (const c of mapa.getStyle().layers) if (c.type === 'fill-extrusion') mapa.setLayoutProperty(c.id, 'visibility', 'none');   // prédios em pé tapam as ruas
  mapa.addSource('pontos', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
  const solto = { 'icon-allow-overlap': true, 'icon-ignore-placement': true, 'symbol-sort-key': ['get', 'ordem'] };
  mapa.addLayer({ id: 'setas', type: 'symbol', source: 'pontos', filter: ['!=', ['get', 'seta'], ''], layout: { ...solto, 'icon-image': ['get', 'seta'], 'icon-rotate': ['get', 'sentido'], 'icon-rotation-alignment': 'map' } });
  mapa.addLayer({ id: 'pontos', type: 'symbol', source: 'pontos', layout: { ...solto, 'icon-image': ['get', 'figura'] } });
  pronto = true; pintar(); mapa.fire('pontos-prontos');
});
mapa.on('moveend', () => {
  const c = mapa.getCenter();
  localStorage.setItem('lugar', JSON.stringify({ centro: [c.lng, c.lat], zoom: mapa.getZoom() }));
  pintar();
});
mapa.on('mousemove', 'pontos', () => { if (!mirar) mapa.getCanvas().style.cursor = 'pointer'; });
mapa.on('mouseleave', 'pontos', () => { mapa.getCanvas().style.cursor = ''; });
mapa.on('click', e => {
  const onde = { lat: e.lngLat.lat, lon: e.lngLat.lng };
  if (mirar) { const m = mirar; mirarPara(); m.fazer(onde); return; }
  const f = pronto && mapa.queryRenderedFeatures([[e.point.x - 4, e.point.y - 4], [e.point.x + 4, e.point.y + 4]], { layers: ['pontos'] })
    .map(x => naTela.get(x.properties.id)).filter(Boolean)
    .sort((a, b) => longe(a, e.point) - longe(b, e.point))[0];
  if (f) abrir(f); else if (atual && !mudou()) fechar();
});

// Botão direito: conferir o lugar no Google Maps antes de marcar.
let clicado = null;
function fecharMenu() { clicado = null; $('menu').hidden = true; }
mapa.on('contextmenu', e => {
  e.preventDefault(); if (mirar) return;
  clicado = { lat: +e.lngLat.lat.toFixed(6), lon: +e.lngLat.lng.toFixed(6), sentido: SEM_SENTIDO };
  const rua = ruaEm(clicado); if (rua?.unica) clicado.sentido = rua.sentido;
  const t = kmDe(clicado), m = $('menu'); $('menu_km').textContent = t; $('menu_km').hidden = !t;
  $('menu_rua').href = naRua(clicado); $('menu_satelite').href = noSatelite(clicado); m.hidden = false;
  const c = $('mapa').getBoundingClientRect();
  m.style.left = Math.max(4, Math.min(c.left + e.point.x, innerWidth - m.offsetWidth - 4)) + 'px'; m.style.top = Math.max(4, Math.min(c.top + e.point.y, innerHeight - m.offsetHeight - 4)) + 'px';
  $('menu_novo').focus({ preventScroll: true });
});
mapa.on('movestart', fecharMenu);
addEventListener('pointerdown', e => { if (!$('menu').contains(e.target)) fecharMenu(); });
$('menu').oncontextmenu = e => e.preventDefault();
$('menu_novo').onclick = () => { const { lat, lon } = clicado; fecharMenu(); criar({ lat, lon }); };
$('menu_rua').onclick = $('menu_satelite').onclick = () => setTimeout(fecharMenu);
const longe = (p, ponto) => { const q = mapa.project([p.lon, p.lat]); return Math.hypot(q.x - ponto.x, q.y - ponto.y); };

/** A rua mais perto, pelo desenho do mapa: direção e se é de mão única. */
function ruaEm(onde) {
  const camadas = mapa.getStyle().layers.filter(c => c['source-layer'] === 'transportation' && c.type === 'line').map(c => c.id);
  const q = mapa.project([onde.lon, onde.lat]), R = 25; let melhor = null;
  for (const f of mapa.queryRenderedFeatures([[q.x - R, q.y - R], [q.x + R, q.y + R]], { layers: camadas })) {
    if (/rail|path|pier|ferry|transit|aerialway|busway/.test(f.properties.class)) continue;
    for (const linha of f.geometry.type === 'LineString' ? [f.geometry.coordinates] : f.geometry.type === 'MultiLineString' ? f.geometry.coordinates : [])
      for (let i = 1; i < linha.length; i++) {
        const a = mapa.project(linha[i - 1]), b = mapa.project(linha[i]), dx = b.x - a.x, dy = b.y - a.y, d2 = dx * dx + dy * dy;
        if (!d2) continue;
        const t = Math.max(0, Math.min(1, ((q.x - a.x) * dx + (q.y - a.y) * dy) / d2)), d = Math.hypot(a.x + t * dx - q.x, a.y + t * dy - q.y);
        if (d <= R && (!melhor || d < melhor.d)) {
          const mao = +f.properties.oneway || 0, g = rumo({ lon: linha[i - 1][0], lat: linha[i - 1][1] }, { lon: linha[i][0], lat: linha[i][1] });
          melhor = { d, unica: mao !== 0, sentido: inteiro(mao < 0 ? g + 180 : g) };
        }
      }
  }
  return melhor;
}

// ---- Edição

let atual = null, inicial = null, novo = false, marca = null, seta = null;   // atual: cópia que está sendo mudada
const mudou = () => !!atual && (novo || !igual(atual, inicial));

function pendente() {
  if (!mudou()) return false;
  $('aviso').textContent = 'Salve ou cancele esta mudança antes.';
  return true;
}

function abrir(p, eNovo = false) {
  if (pendente()) return;
  largar();
  atual = { id: p.id, ...Object.fromEntries(CAMPOS.map(c => [c, p[c]])) }; inicial = { ...atual }; novo = eNovo;
  const caixa = document.createElement('div'); caixa.className = 'escolhido';
  seta = new maplibre.Marker({ element: document.createElement('div'), rotationAlignment: 'map' }).setLngLat([p.lon, p.lat]).addTo(mapa);
  seta.getElement().style.pointerEvents = 'none';
  marca = new maplibre.Marker({ element: caixa, draggable: true }).setLngLat([p.lon, p.lat]).addTo(mapa);
  marca.on('drag', () => seta.setLngLat(marca.getLngLat()));
  marca.on('dragend', () => { const l = marca.getLngLat(); trocar({ lat: +l.lat.toFixed(6), lon: +l.lng.toFixed(6) }); });
  caixa.addEventListener('click', e => e.stopPropagation());
  $('inicio').hidden = true; $('edicao').hidden = false; $('aviso').textContent = '';
  montar(); pintar(); $('titulo').focus({ preventScroll: true }); document.querySelector('aside').scrollTop = 0;
}

function largar() { marca?.remove(); seta?.remove(); marca = seta = atual = inicial = null; if (mirar) mirarPara(); }
function fechar() { largar(); $('inicio').hidden = false; $('edicao').hidden = true; pintar(); }
function trocar(m) { Object.assign(atual, m); $('aviso').textContent = ''; montar(); }

function criar(onde) {
  if (pendente()) return;
  const rua = ruaEm(onde);
  abrir({ id: 'u' + crypto.randomUUID().replaceAll('-', '').slice(0, 16), tipo: 'RADAR', lat: +onde.lat.toFixed(6), lon: +onde.lon.toFixed(6), limite: 0, sentido: rua ? rua.sentido : SEM_SENTIDO, valor: 0 }, true);
}

function opcoes(onde, itens) {
  $(onde).replaceChildren(...itens.map(([texto, ligado, fazer]) => {
    const b = document.createElement('button'); b.type = 'button'; b.textContent = texto; b.setAttribute('aria-pressed', ligado);
    b.onclick = () => { const n = [...$(onde).children].indexOf(b); fazer(); $(onde).children[n]?.focus(); }; return b;
  }));
}

function mudarTipo(t) {
  const m = { tipo: t, limite: TIPOS[t].limite ? atual.limite : 0 };
  if (!!TIPOS[t].elevacao !== elevacao(atual)) {
    m.valor = 0;
    if (TIPOS[t].elevacao && atual.sentido === SEM_SENTIDO) m.sentido = AMBOS;
    if (novo && TIPOS[t].elevacao && atual.sentido >= 0 && ruaEm(atual)?.unica === false) m.valor = MAO_DUPLA;   // atravessa a rua toda
  }
  trocar(m);
}

/** Google Maps em outra aba. Na rua, 25 m antes do ponto e olhando para onde o carro vai: a placa e o radar ficam à frente. */
function naRua(p) {
  const r = p.sentido * Math.PI / 180, antes = p.sentido < 0 ? 0 : 25 / 111195;
  const olho = `${(p.lat - antes * Math.cos(r)).toFixed(6)},${(p.lon - antes * Math.sin(r) / Math.cos(p.lat * Math.PI / 180)).toFixed(6)}`;
  return `https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${encodeURIComponent(olho)}${p.sentido < 0 ? '' : `&heading=${p.sentido}`}`;
}
const noSatelite = p => `https://www.google.com/maps/@?api=1&map_action=map&center=${encodeURIComponent(`${p.lat},${p.lon}`)}&zoom=20&basemap=satellite`;

function montar() {
  const p = atual, t = TIPOS[p.tipo], lombada = elevacao(p), rua = maoDupla(p), a = avisos.get(p.id);
  $('titulo').textContent = novo ? 'Novo ponto' : `${t.figura} ${t.nome}`.trim();
  $('origem').textContent = novo ? 'Escolha o que é e confira a direção.' : a ? `${a.apagado ? 'Excluído' : 'Marcado'}${a.autor ? ' por ' + a.autor : ''} em ${quando(a.visto)}.` : p.id[0] === 'd' ? 'Da lista oficial do DER-SP.' : p.id.startsWith('cet') ? 'Da lista oficial da CET, de São Paulo.' : 'Da base inicial (OpenStreetMap).';
  mostrarKm();
  $('na_rua').href = naRua(p); $('no_satelite').href = noSatelite(p);
  opcoes('tipos', NOMES.map(n => [`${TIPOS[n].figura} ${TIPOS[n].nome}`.trim(), p.tipo === n, () => mudarTipo(n)]));
  $('limites').hidden = !t.limite;
  const lista = [...new Set([0, ...VELOCIDADES, p.limite])].sort((x, y) => x - y);
  opcoes('velocidades', lista.map(v => [v ? `${v}` : 'Não sei', p.limite === v, () => trocar({ limite: v })]));
  const g = () => p.sentido >= 0 ? p.sentido : ruaEm(p)?.sentido ?? 0;
  opcoes('sentidos', [
    ['Um sentido', p.sentido >= 0 && !rua, () => trocar({ sentido: g(), ...(lombada && { valor: 0 }) })],
    ...(lombada ? [['Os dois sentidos da rua', rua, () => trocar({ sentido: g(), valor: MAO_DUPLA })]] : []),
    [lombada ? 'Qualquer direção' : 'Os dois sentidos', p.sentido === AMBOS, () => trocar({ sentido: AMBOS, ...(lombada && { valor: 0 }) })],
    ...(lombada ? [] : [['Não sei', p.sentido === SEM_SENTIDO, () => trocar({ sentido: SEM_SENTIDO })]]),
  ]);
  $('direcao').hidden = p.sentido < 0;
  if (p.sentido >= 0) {
    $('seta').replaceChildren(desenharSeta(rua)); $('seta').style.transform = `rotate(${p.sentido}deg)`;
    $('para').textContent = rua ? `Rua de ${direcao(p.sentido)} a ${direcao((p.sentido + 180) % 360)}` : `Vale para quem vai para o ${direcao(p.sentido)}`;
    $('graus').value = p.sentido; $('inverter').hidden = rua;
  }
  marca.getElement().replaceChildren(desenhar(p)); marca.setLngLat([p.lon, p.lat]); seta.setLngLat([p.lon, p.lat]);
  seta.getElement().replaceChildren(...(p.sentido < 0 ? [] : [desenharSeta(rua)])); seta.setRotation(Math.max(p.sentido, 0));
  const apagado = !!a?.apagado;
  $('salvar').textContent = novo ? 'Marcar' : apagado ? 'Voltar a avisar' : mudou() ? 'Salvar' : 'Confirmar que está certo';
  $('excluir').hidden = novo || apagado; $('excluir').textContent = 'Não existe'; $('excluir').classList.remove('certeza');
  $('original').hidden = novo || !a || !base.has(p.id);
}

$('graus').oninput = e => trocar({ sentido: +e.target.value });
$('inverter').onclick = () => trocar({ sentido: (atual.sentido + 180) % 360 });
$('apontar').onclick = () => mirarPara('Clique no mapa, mais adiante na rua, para onde o carro vai', onde => trocar({ sentido: inteiro(rumo(atual, onde)) }));
$('cancelar').onclick = fechar;
$('novo').onclick = () => mirar && !atual ? mirarPara() : pendente() || (atual && fechar(), mirarPara('Clique no lugar exato do ponto, em cima da rua', criar));

$('salvar').onclick = () => {
  const p = { ...atual }, eNovo = novo;
  // Um ponto da base tem no celular o traçado da rua dele. Em outro lugar, vira um ponto novo, e o antigo é apagado.
  if (!eNovo && base.has(p.id) && (p.lat !== base.get(p.id).lat || p.lon !== base.get(p.id).lon))
    return gravar([[inicial, true], [{ ...p, id: 'u' + crypto.randomUUID().replaceAll('-', '').slice(0, 16) }, false]], 'Ponto mudado de lugar.');
  gravar([[p, false]], eNovo ? 'Ponto marcado.' : 'Mudança salva.');
};
$('excluir').onclick = e => {
  const b = e.currentTarget;
  if (!b.classList.contains('certeza')) { b.classList.add('certeza'); b.textContent = 'Excluir mesmo?'; return; }
  gravar([[inicial, true]], 'Ponto excluído.');
};
$('original').onclick = () => gravar([[base.get(atual.id), false]], 'Voltou ao original.');
addEventListener('beforeunload', e => { if (mudou()) e.preventDefault(); });
addEventListener('keydown', e => {
  if (e.key !== 'Escape') return;
  if (!$('menu').hidden) fecharMenu(); else if (!$('achados').hidden) $('achados').hidden = true; else if (mirar) mirarPara(); else if (atual && !mudou()) fechar();
});

// ---- Grupo no Firebase

const app = initializeApp({ projectId: 'pvscom-alerta-via', appId: '1:880640924100:android:6de827634f8fb42fb2ec91', apiKey: 'AIzaSyDiuln6wOkl4nLsQu8eoGro2S6h_mIsJzE' });
const entrada = getAuth(app), banco = getFirestore(app);
if (testar) { connectAuthEmulator(entrada, 'http://localhost:9099', { disableWarnings: true }); connectFirestoreEmulator(banco, 'localhost', 8080); }
let codigo = '', parar = null;
const bonito = c => c.match(/.{4}/g).join('-');
const quando = ms => new Date(ms).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });

function avisoDe(m) {
  if (!TIPOS[m.tipo] || typeof m.id !== 'string' || typeof m.lat !== 'number' || typeof m.lon !== 'number') return null;
  return { id: m.id, tipo: m.tipo, lat: m.lat, lon: m.lon, limite: m.limite ?? 0, sentido: m.sentido ?? SEM_SENTIDO, valor: m.valor ?? 0, autor: m.autor ?? '', visto: m.visto ?? 0, apagado: m.apagado === true };
}

async function ligar(c) {
  await signInAnonymously(entrada);
  await new Promise((certo, errado) => {
    parar = onSnapshot(collection(banco, 'grupos', c, 'avisos'), { includeMetadataChanges: true }, s => {
      if (codigo !== c && codigo) return;
      codigo = c;
      for (const m of s.docChanges()) { const a = avisoDe(m.doc.data()); if (a) avisos.set(a.id, a); }
      $('estado').textContent = s.metadata.hasPendingWrites ? 'Enviando…' : s.metadata.fromCache ? 'Sem conexão. As mudanças seguem quando a internet voltar; não feche esta página.'
        : avisos.size ? `${avisos.size} ${avisos.size === 1 ? 'mudança' : 'mudanças'} no grupo. Em dia.` : 'Este grupo ainda não tem nada. Confira se o código é igual ao do celular.';
      if (!s.metadata.fromCache) certo();
      $('entrar').hidden = true; $('dentro').hidden = false; $('qual').textContent = bonito(c);
      recentes(); pintar();
    }, e => { console.error(e); sair(); $('erro').textContent = 'A conexão com o grupo caiu. Entre de novo.'; errado(e); });
    setTimeout(() => errado(Error('demorou')), 20000);
  });
}

function sair() {
  parar?.(); parar = null; codigo = ''; avisos = new Map();
  $('entrar').hidden = false; $('dentro').hidden = true; $('recentes').hidden = true; pintar();
}

$('acesso').onsubmit = async e => {
  e.preventDefault();
  const c = $('codigo').value.toUpperCase().replace(/[^A-Z0-9]/g, ''), b = e.submitter ?? $('acesso').querySelector('button');
  if (!LETRAS.test(c)) { $('erro').textContent = 'O código tem 12 letras e números, como aparece no celular.'; return; }
  $('erro').textContent = ''; b.disabled = true; b.textContent = 'Entrando…';
  try {
    await ligar(c);
    localStorage.setItem('nome', $('nome').value.trim());
    if ($('lembrar').checked) localStorage.setItem('codigo', c); else localStorage.removeItem('codigo');
  } catch (x) { console.error(x); if (!codigo) { parar?.(); $('erro').textContent = 'Não consegui entrar. Confira a internet e tente de novo.'; } }
  b.disabled = false; b.textContent = 'Entrar';
};
$('sair').onclick = () => { localStorage.removeItem('codigo'); localStorage.removeItem('ruas'); for (const k in ruas) delete ruas[k]; $('codigo').value = ''; $('lembrar').checked = false; sair(); };

let desfazer = null, relogio = 0;
/** [mudancas]: pares de ponto e se foi apagado. Uma conta só: ou vão todas, ou nenhuma. */
function gravar(mudancas, texto, volta = false) {
  if (!codigo) { $('aviso').textContent = 'Para salvar, cancele e entre no grupo, no início.'; return; }
  const antes = mudancas.map(([p]) => avisos.has(p.id) ? [avisos.get(p.id), avisos.get(p.id).apagado] : [base.get(p.id) ?? p, !base.has(p.id)]);
  const lote = writeBatch(banco), autor = $('nome').value.trim().slice(0, 20), meu = codigo;
  for (const [p, apagado] of mudancas) {
    const visto = Math.max(Date.now(), (avisos.get(p.id)?.visto ?? 0) + 1);   // no celular vale o mais recente
    lote.set(doc(banco, 'grupos', codigo, 'avisos', p.id), { id: p.id, ...Object.fromEntries(CAMPOS.map(c => [c, p[c]])), autor, visto, apagado });
  }
  lote.commit().catch(e => { console.error(e); if (meu === codigo) recado('Não foi possível salvar. Tente de novo.'); });
  fechar(); desfazer = volta ? null : antes; recado(texto);
}
function recado(texto) {
  $('recado').firstElementChild.textContent = texto; $('recado').lastElementChild.hidden = !desfazer; $('recado').hidden = false;
  clearTimeout(relogio); relogio = setTimeout(() => { $('recado').hidden = true; desfazer = null; }, 12000);
}
$('recado').lastElementChild.onclick = () => { if (!pendente()) gravar(desfazer, 'Desfeito.', true); };

const paraQuem = p => p.sentido === SEM_SENTIDO ? 'direção não informada' : p.sentido === AMBOS ? (elevacao(p) ? 'qualquer direção' : 'os dois sentidos') : maoDupla(p) ? 'os dois sentidos da rua' : 'para o ' + direcao(p.sentido);
/** O que há de diferente do ponto que vem com o aplicativo. */
function comparar(a) {
  const b = base.get(a.id);
  if (!b) return a.id[0] !== 'u' ? '' : a.apagado ? 'Marcado pelo grupo e depois excluído' : 'Marcado pelo grupo';
  if (a.apagado) return 'Já vinha no aplicativo';
  const d = [];
  if (a.tipo !== b.tipo) d.push(TIPOS[b.tipo].nome.toLowerCase());
  if (a.limite !== b.limite) d.push(b.limite ? b.limite + ' km/h' : 'sem velocidade');
  if (paraQuem(a) !== paraQuem(b)) d.push(paraQuem(b));
  return d.length ? 'Original: ' + d.join(', ') : 'Igual ao original';
}

let todas = false;
function recentes() {
  const tudo = [...avisos.values()].sort((a, b) => b.visto - a.visto), l = todas ? tudo : tudo.slice(0, 15), itens = []; let dia = '';
  const texto = (marca, t, classe = '') => { const e = document.createElement(marca); e.textContent = t; e.className = classe; return e; };
  for (const a of l) {
    const t = TIPOS[a.tipo], venceu = !a.apagado && !vale(a, Date.now()), d = new Date(a.visto).toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' });
    if (d !== dia) itens.push(texto('li', dia = d, 'dia'));
    const li = document.createElement('li'), b = document.createElement('button'); b.type = 'button';
    const nome = texto('span', `${t.figura} ${t.nome}${a.limite ? ' ' + a.limite : ''}`.trim());
    if (a.apagado || venceu) nome.append(texto('i', a.apagado ? 'excluído' : 'venceu'));
    const rua = texto('small', ruas[lugarDe(a)] ?? '', 'rua'); rua.dataset.lugar = lugarDe(a);
    const km = kmDe(a);
    b.append(nome, rua, ...(km ? [texto('small', km, 'km')] : []), texto('small', [new Date(a.visto).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }), a.autor, a.apagado || a.sentido >= 0 || !elevacao(a) ? '' : 'sem direção', comparar(a)].filter(Boolean).join(' · ')));
    b.onclick = () => { if (pendente()) return; mapa.jumpTo({ center: [a.lon, a.lat], zoom: Math.max(mapa.getZoom(), 16) }); abrir(a); };
    li.append(b); itens.push(li);
  }
  $('recentes').hidden = !l.length; $('lista').replaceChildren(...itens);
  $('mais').hidden = tudo.length <= 15; $('mais').textContent = todas ? 'Mostrar só as últimas' : `Mostrar todas (${tudo.length})`;
  nomearRuas();
}
$('mais').onclick = () => { todas = !todas; recentes(); };

// Nome da rua de cada mudança, do OpenStreetMap: um pedido por segundo, como o serviço pede, e guardado neste navegador.
const lugarDe = p => `${p.lat.toFixed(5)},${p.lon.toFixed(5)}`;
const ruas = JSON.parse(localStorage.getItem('ruas') || '{}');
let nomeando = false;
async function nomearRuas() {
  if (nomeando) return;
  nomeando = true;
  try {
    for (let e; (e = [...document.querySelectorAll('#lista .rua')].find(x => !(x.dataset.lugar in ruas)));) {
      const onde = e.dataset.lugar, [lat, lon] = onde.split(',');
      const r = await fetch('https://nominatim.openstreetmap.org/reverse?' + new URLSearchParams({ format: 'jsonv2', zoom: 17, 'accept-language': 'pt-BR', lat, lon }));
      if (!r.ok) throw Error(r.status);
      const a = (await r.json()).address ?? {};
      ruas[onde] = [a.road, a.suburb, a.city ?? a.town ?? a.village ?? a.municipality].filter(Boolean).join(', ');
      localStorage.setItem('ruas', JSON.stringify(ruas));
      for (const x of document.querySelectorAll('#lista .rua')) if (x.dataset.lugar === onde) x.textContent = ruas[onde];
      await new Promise(f => setTimeout(f, 1100));
    }
  } catch (x) { console.warn('nomes das ruas', x); }   // sem o nome, a lista continua servindo
  nomeando = false;
}

// ---- Quilômetro da rodovia (km.txt, feito por base/quilometros.py)

const trechos = [], placas = new Map(), acertos = new Map();
const kmTexto = n => n.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1, useGrouping: false });

/** Da conta oficial para o número da placa. `certo`: há placa por perto confirmando. */
function pelaPlaca(rodovia, km) {
  const c = acertos.get(rodovia) ?? []; let a, b;
  for (const x of c) if (x[0] <= km) a = x; else { b = x; break; }
  const certo = Math.min(a ? km - a[0] : 99, b ? b[0] - km : 99) < 3;
  if (a && b && b[0] - a[0] <= 10) return { km: km + a[1] + (b[1] - a[1]) * (km - a[0]) / (b[0] - a[0]), certo };
  const p = !b || a && km - a[0] < b[0] - km ? a : b;
  return { km: p ? km + p[1] * Math.max(0, 1 - Math.abs(p[0] - km) / 5) : km, certo };
}

/** Distância do ponto à linha, em metros, e em que fração do comprimento dela. */
function naLinha(lat, lon, g) {
  const c = Math.cos(lat * Math.PI / 180); let longe = Infinity, onde = 0, soma = 0;
  for (let i = 1; i < g.length; i++) {
    const [y, x] = g[i - 1], dx = (g[i][1] - x) * c, dy = g[i][0] - y, m = Math.hypot(dx, dy), px = (lon - x) * c, py = lat - y;
    const q = m ? Math.max(0, Math.min(1, (px * dx + py * dy) / (m * m))) : 0, d = 111195 * Math.hypot(px - q * dx, py - q * dy);
    if (d < longe) { longe = d; onde = soma + q * m; }
    soma += m;
  }
  return [longe, onde / (soma || 1)];
}

/** "SP-270, km 101,5"; vazio fora de rodovia ou onde não se sabe. */
function kmDe(p) {
  let melhor = null;
  for (const t of trechos) {
    if (p.lat < t.s || p.lat > t.n || p.lon < t.o || p.lon > t.l) continue;
    const [d, q] = naLinha(p.lat, p.lon, t.g);
    if (d < 45 && (!melhor || d < melhor.d)) melhor = { d, rodovia: t.rodovia, ...pelaPlaca(t.rodovia, t.a + (t.b - t.a) * q) };
  }
  if (!melhor) for (const [rodovia, l] of placas) {   // entre duas placas seguidas da mesma rodovia
    const perto = l.filter(x => Math.abs(x.lat - p.lat) < .015 && Math.abs(x.lon - p.lon) < .015);
    for (const a of perto) for (const b of perto) {
      if (b.km !== a.km + 1) continue;
      const g = [[a.lat, a.lon], [b.lat, b.lon]], m = 111195 * Math.hypot(b.lat - a.lat, (b.lon - a.lon) * Math.cos(p.lat * Math.PI / 180)), [d, q] = naLinha(p.lat, p.lon, g);
      if (m > 600 && m < 1500 && d < 120 && q > 0 && q < 1 && (!melhor || d < melhor.d)) melhor = { d, rodovia, km: a.km + q, certo: true };
    }
  }
  return !melhor ? '' : `${melhor.rodovia}, ${melhor.certo ? 'km ' + kmTexto(melhor.km) : 'perto do km ' + Math.round(melhor.km)}`;
}

async function carregarKm() {
  const r = await fetch('km.txt'); if (!r.ok) throw Error(r.status);
  const nomes = [];
  for (const linha of (await r.text()).split('\n')) {
    const [tipo, rodovia, ...v] = linha.split(','), n = v.map(Number);
    if (tipo === 'C') acertos.set(rodovia, n.reduce((l, x, i) => (i % 2 ? l.at(-1).push(x) : l.push([x]), l), []));
    else if (tipo === 'M') { if (!placas.has(rodovia)) placas.set(rodovia, []); placas.get(rodovia).push({ km: n[0], lat: n[1] / 1e5, lon: n[2] / 1e5 }); }
    else if (tipo === 'T') {
      const g = []; let y = 0, x = 0;
      for (let i = 2; i < n.length; i += 2) g.push([(y += n[i]) / 1e5, (x += n[i + 1]) / 1e5]);
      const ys = g.map(p => p[0]), xs = g.map(p => p[1]), f = .001;
      trechos.push({ rodovia, a: n[0], b: n[1], g, s: Math.min(...ys) - f, n: Math.max(...ys) + f, o: Math.min(...xs) - f, l: Math.max(...xs) + f });
    }
  }
  const marcar = (km, lat, lon) => nomes.push({ type: 'Feature', geometry: { type: 'Point', coordinates: [lon, lat] }, properties: { km: `km ${km}`, dez: km % 10 === 0 } });
  for (const t of trechos) {   // anda pelo trecho e marca onde o número da placa vira
    let soma = 0; const m = t.g.map((p, i) => soma += i ? Math.hypot(p[0] - t.g[i - 1][0], (p[1] - t.g[i - 1][1]) * Math.cos(p[0] * Math.PI / 180)) : 0);
    const passos = Math.max(1, Math.ceil((t.b - t.a) / .05)); let antes = null, i = 1;
    for (let k = 0; k <= passos; k++) {
      const q = k / passos, km = Math.floor(pelaPlaca(t.rodovia, t.a + (t.b - t.a) * q).km + 1e-6);
      if (antes !== null && km > antes || k === 0 && Number.isInteger(t.a) && !acertos.has(t.rodovia)) {
        while (i < m.length - 1 && m[i] < q * soma) i++;
        const u = m[i] > m[i - 1] ? (q * soma - m[i - 1]) / (m[i] - m[i - 1]) : 0, a = t.g[i - 1], b = t.g[i];
        marcar(km, a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u);
      }
      antes = km;
    }
  }
  for (const l of placas.values()) for (const p of l) marcar(p.km, p.lat, p.lon);
  const desenharKm = () => {
    mapa.addSource('km', { type: 'geojson', data: { type: 'FeatureCollection', features: nomes } });
    for (const [id, filtro, zoom] of [['km-dez', true, 10], ['km-um', false, 12]]) mapa.addLayer({ id, type: 'symbol', source: 'km', minzoom: zoom, filter: ['==', ['get', 'dez'], filtro],
      layout: { 'text-field': ['get', 'km'], 'text-font': ['Noto Sans Bold'], 'text-size': 12, 'text-anchor': 'bottom', 'text-offset': [0, -.5], 'text-padding': 6 },
      paint: { 'text-color': '#0b5d3b', 'text-halo-color': '#fff', 'text-halo-width': 2 } }, 'setas');
  };
  if (pronto) desenharKm(); else mapa.once('pontos-prontos', desenharKm);
  mostrarKm(); if (codigo) recentes();
}

function mostrarKm() { const t = atual ? kmDe(atual) : ''; $('km').textContent = t; $('km').hidden = !t; }

// ---- Filtros e busca

const FILTROS = { radares: 'Radares', lombadas: 'Lombadas', pedagios: 'Pedágios', temporarios: 'Temporários', excluidos: 'Excluídos' };
function filtros() { opcoes('filtros', Object.entries(FILTROS).map(([k, n]) => [n, mostrar[k], () => { mostrar[k] = !mostrar[k]; filtros(); pintar(); }])); }

$('busca').onsubmit = async e => {
  e.preventDefault();
  const texto = $('lugar').value.trim(), lista = $('achados'); if (!texto) return;
  const dizer = t => { const li = document.createElement('li'), s = document.createElement('span'); s.textContent = t; li.append(s); lista.replaceChildren(li); lista.hidden = false; };
  dizer('Buscando…');
  try {
    // Serviço gratuito do OpenStreetMap: só busca quando a pessoa pede, nunca a cada letra.
    const r = await fetch('https://nominatim.openstreetmap.org/search?' + new URLSearchParams({ format: 'jsonv2', limit: 6, countrycodes: 'br', 'accept-language': 'pt-BR', q: texto }));
    if (!r.ok) throw Error(r.status);
    const achados = await r.json();
    if (!achados.length) return dizer('Nada encontrado. Tente com a rua e a cidade.');
    lista.replaceChildren(...achados.map(a => {
      const li = document.createElement('li'), b = document.createElement('button'); b.type = 'button'; b.textContent = a.display_name;
      b.onclick = () => { const [s, n, o, l] = a.boundingbox.map(Number); lista.hidden = true; mapa.fitBounds([[o, s], [l, n]], { maxZoom: 17, padding: 40, duration: 0 }); };
      li.append(b); return li;
    }));
    lista.querySelector('button').focus();
  } catch (x) { console.error(x); dizer('A busca não respondeu. Tente de novo daqui a pouco.'); }
};
addEventListener('click', e => { if (!$('busca').contains(e.target)) $('achados').hidden = true; });

filtros(); dica();
$('nome').value = localStorage.getItem('nome') ?? '';
if (localStorage.getItem('codigo')) { $('codigo').value = localStorage.getItem('codigo'); $('lembrar').checked = true; $('acesso').requestSubmit(); }
lerBase().then(() => { pintar(); if (codigo) recentes(); }).catch(e => { console.error(e); $('dica').textContent = 'Não consegui carregar os pontos. Atualize a página.'; });
carregarKm().catch(e => console.warn('quilômetros', e));   // sem eles, o editor continua servindo
setInterval(() => { if (!document.hidden) pintar(); }, 60000);   // os temporários vencem
if (testar) window.teste = { mapa, base, avisos: () => avisos, tela: () => naTela, atual: () => atual, ruaEm, kmDe, trechos, abrir };
