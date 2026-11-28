// Imagens com IA: a foto da peça vira foto de anúncio, com a chave do próprio usuário.
// Serviços: OpenAI ou qualquer serviço compatível com a API da OpenAI (Base URL editável: chaves compradas em lojas
// e gateways) e Google Gemini. A chave fica só neste aparelho (localStorage): não vai para o banco de dados nem para o
// backup. No app do iPhone/iPad os pedidos saem pela rede do próprio aparelho (plataforma.http), sem bloqueio de CORS.
import { dentroDoClaude } from './storage.js'
import { plataforma } from './plataforma.js'

const CHAVE_LOCAL = 'bancada3d.ia.chave'

export const SERVICOS = [
  {
    valor: 'openai',
    rotulo: 'OpenAI ou compatível',
    baseUrl: 'https://api.openai.com/v1',
    modelo: 'gpt-image-1',
    exemploChave: 'sk-...',
    ondePegar: 'https://platform.openai.com/api-keys',
  },
  {
    valor: 'gemini',
    rotulo: 'Google Gemini',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    modelo: 'gemini-2.5-flash-image',
    exemploChave: 'AIza...',
    ondePegar: 'https://aistudio.google.com/apikey',
  },
]

export function servicoDe(valor) {
  return SERVICOS.find((s) => s.valor === valor) || SERVICOS[0]
}

/** Jeitos de pedir a imagem num serviço compatível com a OpenAI. */
export const METODOS = [
  { valor: 'auto', rotulo: 'Automático (recomendado)' },
  { valor: 'edits', rotulo: 'Edição de imagem (/images/edits)' },
  { valor: 'responses', rotulo: 'Ferramenta de imagem (/responses)' },
  { valor: 'chat', rotulo: 'Chat com imagem (/chat/completions)' },
]

export const QUALIDADES = [
  { valor: 'high', rotulo: 'Alta' },
  { valor: 'medium', rotulo: 'Média (mais barata)' },
  { valor: 'low', rotulo: 'Baixa (rascunho)' },
]

/** Pedido padrão: a mesma peça, em fundo branco, pronta para anúncio. */
export const PROMPT_PADRAO = [
  'Fundo branco, qualidade extrema, imagem para anúncio sem escritas, seguindo todas as regras a seguir:',
  '- Não alterar a fisionomia do objeto, mantendo as características do produto.',
  '- Manter a proporção e a posição original da referência.',
  '- Não alterar a posição de onde foi tirada a foto.',
  '- Não alterar o tamanho da peça.',
  '- Qualidade extrema: melhorar levemente o acabamento da peça, mantendo o realismo de uma fotografia, e melhorar as soldas do produto.',
].join('\n')

const REGRAS_CENA = [
  '- Não alterar a fisionomia do objeto, mantendo as características do produto (forma, cores, detalhes e textura).',
  '- Não alterar o tamanho da peça: escala realista para o ambiente.',
  '- Manter o realismo de uma fotografia, com luz e sombras naturais.',
  '- Melhorar levemente o acabamento da peça e as soldas do produto.',
]

/** Pedido para colocar a peça num ambiente (cenas de defaults.js). */
export function textoDaCena(cena) {
  return [`Coloque o produto ${cena}. Qualidade extrema, imagem para anúncio sem escritas, seguindo todas as regras a seguir:`, ...REGRAS_CENA].join('\n')
}

/** O que vai para a IA: a foto anexada é a referência e o pedido diz como ela deve ficar. */
export function montarPedido(instrucoes, nome) {
  const n = String(nome || '').replace(/\s+/g, ' ').trim()
  const t = String(instrucoes || '').trim() || PROMPT_PADRAO
  return `Edite a foto anexada, que é a referência do produto${n ? ` (${n})` : ''}.\n${t}`
}

// ---------- Chave (só neste aparelho) ----------

/** Tira espaços, quebras de linha, caracteres invisíveis e um "Bearer" colado junto. */
export function limparChave(chave) {
  return String(chave || '')
    .replace(/^\s*bearer\s+/i, '')
    .replace(/[\s​-‍⁠﻿]+/g, '')
}

export function lerChave(servico) {
  try {
    return localStorage.getItem(`${CHAVE_LOCAL}.${servico}`) || ''
  } catch (e) {
    return ''
  }
}

export function gravarChave(servico, chave) {
  const c = limparChave(chave)
  try {
    if (c) localStorage.setItem(`${CHAVE_LOCAL}.${servico}`, c)
    else localStorage.removeItem(`${CHAVE_LOCAL}.${servico}`)
    return true
  } catch (e) {
    return false
  }
}

// ---------- Endereço (Base URL) ----------

/**
 * Endereço que o app vai usar. Vazio = oficial. Sem https:// → acrescenta. Só o domínio → acrescenta /v1 (OpenAI) ou
 * /v1beta (Gemini). Endereço de uma rota colado por engano (…/v1/chat/completions) → fica só a base.
 */
export function normalizarBase(url, servico) {
  const padrao = servicoDe(servico).baseUrl
  let u = String(url || '').trim()
  if (!u) return padrao
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(u)) u = 'https://' + u
  u = u.replace(/[?#].*$/, '').replace(/\/+$/, '')
  u = u.replace(/\/models\/[^/]+:\w+$/i, '')
  u = u.replace(/\/(chat\/completions|completions|responses|images\/(generations|edits|variations)|models(\/[^/]*)?|embeddings)$/i, '')
  try {
    const p = new URL(u)
    if (p.pathname === '/' || p.pathname === '') u = p.origin + (servico === 'gemini' ? '/v1beta' : '/v1')
  } catch (e) {
    /* endereço estranho: a conexão avisa */
  }
  return u.replace(/\/+$/, '')
}

export function hostDe(url) {
  try {
    return new URL(url).host || String(url || '')
  } catch (e) {
    return String(url || '')
  }
}

/** Parece um modelo que gera imagem (pelo nome)? */
export function modeloDeImagem(id) {
  return /(image|imagen|dall-?e|flux|seedream|banana|stable-?diffusion|sdxl|kolors|recraft|ideogram|midjourney)/i.test(String(id || ''))
}

const ehGptImage = (modelo) => /^(gpt-image|chatgpt-image)/i.test(String(modelo || ''))

/** Tamanho pedido aos modelos gpt-image, seguindo o formato da foto (em pé, deitada ou quadrada). */
export function tamanhoPara(proporcao) {
  if (!(proporcao > 0)) return '1024x1024'
  if (proporcao < 0.83) return '1024x1536'
  if (proporcao > 1.2) return '1536x1024'
  return '1024x1024'
}

export function ordemDosJeitos(metodo, modelo) {
  if (metodo === 'edits' || metodo === 'responses' || metodo === 'chat') return [metodo]
  return modeloDeImagem(modelo) ? ['edits', 'chat'] : ['responses', 'chat']
}

function servicoSalvo(ia) {
  if (Number(ia.versao) >= 2) return ia.provedor === 'gemini' ? 'gemini' : 'openai'
  // configuração de antes da Base URL: fica com o serviço que já tem chave neste aparelho
  if (lerChave('gemini') && !lerChave('openai')) return 'gemini'
  return 'openai'
}

/** Conexão cadastrada em Configurações (a chave vem deste aparelho). */
export function conexaoSalva(cfg) {
  const ia = (cfg && cfg.ia) || {}
  const servico = servicoSalvo(ia)
  const s = servicoDe(servico)
  const gem = servico === 'gemini'
  const base = gem ? ia.baseUrlGemini : ia.baseUrlOpenai
  const modelo = String((gem ? ia.modeloGemini : ia.modeloOpenai) || '').trim().replace(/^models\//, '') || s.modelo
  return {
    servico,
    baseDigitada: String(base || ''),
    baseUrl: normalizarBase(base, servico),
    chave: lerChave(servico),
    modelo,
    metodo: METODOS.some((m) => m.valor === ia.metodoOpenai) ? ia.metodoOpenai : 'auto',
    qualidade: QUALIDADES.some((q) => q.valor === ia.qualidade) ? ia.qualidade : 'high',
  }
}

// ---------- Rede ----------

function falhaDeRede(tipo, detalhe) {
  return Object.assign(new Error(detalhe || tipo), { rede: tipo, detalhe: detalhe || '' })
}

function base64ParaBlob(base64, tipo) {
  const bin = atob(base64)
  const arr = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i)
  return new Blob([arr], { type: tipo })
}

function blobParaBase64(blob) {
  return new Promise((resolve, reject) => {
    const r = new FileReader()
    r.onload = () => resolve(String(r.result).split(',')[1] || '')
    r.onerror = () => reject(r.error || new Error('Não foi possível ler a imagem.'))
    r.readAsDataURL(blob)
  })
}

/**
 * Pedido HTTP pelo navegador. { url, method, headers, json | campos, binario, tempo } → { status, tipo, dados }.
 * campos: [{ nome, valor }] ou [{ nome, arquivo: { base64, tipo, nome } }] (multipart). binario: dados em base64.
 */
export async function httpWeb({ url, method = 'GET', headers = {}, json, campos, binario = false, tempo = 300000 }) {
  const ctrl = typeof AbortController === 'function' ? new AbortController() : null
  const timer = ctrl ? setTimeout(() => ctrl.abort(), tempo) : null
  const h = { ...headers }
  let body
  if (json !== undefined) {
    h['Content-Type'] = 'application/json'
    body = JSON.stringify(json)
  } else if (campos) {
    body = new FormData()
    for (const c of campos) {
      if (c.arquivo) body.append(c.nome, base64ParaBlob(c.arquivo.base64, c.arquivo.tipo), c.arquivo.nome)
      else body.append(c.nome, String(c.valor))
    }
  }
  try {
    const resp = await fetch(url, { method, headers: h, body, signal: ctrl ? ctrl.signal : undefined })
    const tipo = resp.headers.get('content-type') || ''
    const dados = binario ? await blobParaBase64(await resp.blob()) : await resp.text()
    return { status: resp.status, tipo, dados }
  } catch (e) {
    if (e && e.name === 'AbortError') throw falhaDeRede('tempo')
    throw falhaDeRede('falha', e && e.message)
  } finally {
    if (timer) clearTimeout(timer)
  }
}

const httpPadrao = () => plataforma.http || httpWeb

function lerCorpo(r) {
  if (r && r.dados && typeof r.dados === 'object') return r.dados
  const t = typeof r?.dados === 'string' ? r.dados.trim() : ''
  if (!t) return {}
  try {
    return JSON.parse(t)
  } catch (e) {
    return { _texto: t }
  }
}

const ehPagina = (c) => typeof c?._texto === 'string' && /^<(!doctype|html|head|body)/i.test(c._texto)

function mensagemDe(c) {
  const e = c && c.error
  const m =
    (typeof e === 'string' ? e : e && (e.message || e.msg)) ||
    c?.message ||
    c?.msg ||
    c?.detail ||
    (typeof c?._texto === 'string' && !ehPagina(c) ? c._texto : '')
  return String(typeof m === 'string' ? m : JSON.stringify(m) || '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 220)
}

// recusa de rota ou recurso (vale tentar outro jeito de pedir)
const RECUSA_DE_ROTA = /(not support|unsupported|invalid url|unknown url|no route|endpoint|not found|does not exist|tool|modalit|image_generation|not allowed|not available|isn't available|não (é )?suportad)/i
// parâmetro opcional recusado (vale repetir sem os extras)
const PARAM_RECUSADO = /(input_fidelity|output_format|output_compression|quality|size|modalities|tool_choice|unknown parameter|unrecognized|unexpected|extra (inputs|fields)|not permitted|additional propert)/i

// gateways (lojas de chave) costumam responder assim quando o plano não tem o modelo ou acabou o saldo
const SEM_MODELO = /(无可用渠道|no available channel|model_not_found|model not found|模型.{0,12}不存在|not available for your (plan|group))/i
const SEM_SALDO = /(额度|余额|insufficient_quota|insufficient balance|quota exceeded|exceeded your current quota|saldo insuficiente)/i

function erroHttp(status, c, x) {
  const msg = mensagemDe(c)
  const det = msg ? ` (${msg})` : ''
  const codigo = String((c && c.error && c.error.code) || '')
  let texto
  let semModelo = false
  if (ehPagina(c)) texto = 'O endereço respondeu com uma página da web, não com a API. Confira a Base URL (normalmente termina em /v1).'
  else if (x.modelo && (SEM_MODELO.test(msg) || codigo === 'model_not_found')) {
    texto = `O serviço não tem o modelo “${x.modelo}” disponível para a sua chave.${det}`
    semModelo = true
  } else if (SEM_SALDO.test(msg) || codigo === 'insufficient_quota') texto = `Sem saldo na chave do serviço. Confira a sua conta.${det}`
  else if (status === 401 || status === 403) texto = `A chave foi recusada pelo serviço. Confira se ela está certa, ativa e com saldo.${det}`
  else if (status === 402) texto = `Sem saldo no serviço. Confira a sua conta.${det}`
  else if (status === 404 && x.modelo && /model/i.test(msg) && !/(url|endpoint|route|rota)/i.test(msg)) {
    texto = `O serviço não tem o modelo “${x.modelo}”.${det}`
    semModelo = true
  }
  else if (status === 404) texto = `O serviço não tem este endereço (${x.rota}). Confira a Base URL.${det}`
  else if (status === 413) texto = 'A foto ficou grande demais para o serviço. Tente uma foto menor.'
  else if (status === 429) texto = `Limite de uso ou saldo esgotado no serviço. Espere um pouco ou confira o saldo.${det}`
  else if (status >= 500) texto = `O serviço teve um problema (erro ${status}). Tente de novo em instantes.${det}`
  else if (x.modelo && /model/i.test(msg) && /(not|invalid|unknown|unsupported|não)/i.test(msg)) texto = `O serviço não aceitou o modelo “${x.modelo}”.${det}`
  else texto = msg || `O serviço recusou o pedido (erro ${status}).`
  const e = new Error(texto)
  e.status = status
  e.trocarJeito = !semModelo && ([404, 405, 415, 501].includes(status) || ((status === 400 || status === 422 || status < 300) && RECUSA_DE_ROTA.test(msg)))
  return e
}

function semImagem(texto) {
  const t = String(texto || '').replace(/\s+/g, ' ').trim().slice(0, 160)
  const e = new Error(t ? `O serviço respondeu sem imagem: “${t}”` : 'O serviço respondeu, mas não mandou imagem.')
  e.trocarJeito = true
  e.resposta = t
  return e
}

function mensagemRede(e, host) {
  if (e.rede === 'tempo') return 'O serviço demorou demais para responder. Tente de novo.'
  const d = e.detalhe ? ` (${String(e.detalhe).slice(0, 140)})` : ''
  if (/App Transport|secure connection|conexão segura/i.test(e.detalhe || '')) return `O endereço precisa começar com https://.${d}`
  if (plataforma.nativo) return `Não foi possível conectar a ${host}. Confira a Base URL e a internet.${d}`
  return `Não foi possível conectar a ${host}. Confira a Base URL e a internet. Se estiver tudo certo, o serviço pode não aceitar pedidos feitos pelo navegador (no app do iPhone/iPad isso não acontece).`
}

/** Faz o pedido; se o serviço recusar um parâmetro opcional, repete uma vez sem os extras. */
async function responder(x, rota, pedir, temExtras) {
  let r = await pedir(true)
  let c = lerCorpo(r)
  if (temExtras && (r.status === 400 || r.status === 422) && PARAM_RECUSADO.test(mensagemDe(c))) {
    r = await pedir(false)
    c = lerCorpo(r)
  }
  const erroNoCorpo = c && c.error && !c.data && !c.output && !c.choices && !c.candidates
  if (r.status < 200 || r.status >= 300 || erroNoCorpo || ehPagina(c)) throw erroHttp(r.status, c, { ...x, rota })
  return c
}

const auth = (chave) => ({ Authorization: `Bearer ${chave}` })

function separarDataUrl(dataUrl) {
  const s = String(dataUrl || '')
  const i = s.indexOf(',')
  return { mime: (s.slice(0, i).match(/data:([^;,]+)/) || [])[1] || 'image/jpeg', base64: s.slice(i + 1) }
}

function mimeDoBase64(b) {
  if (b.startsWith('iVBOR')) return 'image/png'
  if (b.startsWith('/9j/')) return 'image/jpeg'
  if (b.startsWith('UklGR')) return 'image/webp'
  return 'image/png'
}

/** Imagem devolvida como data URL, base64 puro ou link (baixa o link). */
async function imagemDe(valor, http) {
  if (!valor || typeof valor !== 'string') return null
  const v = valor.trim()
  if (/^data:image\//i.test(v)) return v
  if (/^https?:\/\//i.test(v)) {
    const r = await http({ url: v, binario: true, tempo: 120000 })
    if (r.status < 200 || r.status >= 300 || !r.dados) throw new Error(`Não foi possível baixar a imagem gerada (erro ${r.status}).`)
    const tipo = (String(r.tipo || '').match(/image\/[a-z0-9.+-]+/i) || [])[0] || mimeDoBase64(String(r.dados))
    return `data:${tipo};base64,${r.dados}`
  }
  const b = v.replace(/\s+/g, '')
  if (/^[A-Za-z0-9+/]+=*$/.test(b) && b.length > 100) return `data:${mimeDoBase64(b)};base64,${b}`
  return null
}

// ---------- Jeitos de pedir ----------

async function pedirEdits(x) {
  const { mime, base64 } = separarDataUrl(x.foto)
  const ext = /png/.test(mime) ? 'png' : /webp/.test(mime) ? 'webp' : 'jpg'
  const extras = ehGptImage(x.modelo)
    ? [
        ['size', x.tamanho],
        ['quality', x.qualidade],
        ['input_fidelity', 'high'],
        ['output_format', 'jpeg'],
      ]
    : []
  const rota = '/images/edits'
  const pedir = (comExtras) =>
    x.http({
      url: x.base + rota,
      method: 'POST',
      headers: auth(x.chave),
      campos: [
        { nome: 'model', valor: x.modelo },
        { nome: 'prompt', valor: x.prompt },
        ...(comExtras ? extras.map(([nome, valor]) => ({ nome, valor })) : []),
        { nome: 'image', arquivo: { base64, tipo: mime, nome: `produto.${ext}` } },
      ],
    })
  const c = await responder(x, rota, pedir, extras.length > 0)
  const item = (Array.isArray(c.data) && c.data[0]) || {}
  const img = await imagemDe(item.b64_json || item.url, x.http)
  if (!img) throw semImagem('')
  return img
}

function textoDeResponses(c) {
  if (typeof c?.output_text === 'string') return c.output_text
  const partes = []
  for (const o of c?.output || []) for (const p of o?.content || []) if (typeof p?.text === 'string') partes.push(p.text)
  return partes.join(' ')
}

async function pedirResponses(x) {
  const rota = '/responses'
  const corpo = (comExtras) => ({
    model: x.modelo,
    input: [
      {
        role: 'user',
        content: [
          { type: 'input_text', text: x.prompt },
          { type: 'input_image', image_url: x.foto },
        ],
      },
    ],
    tools: [comExtras ? { type: 'image_generation', size: x.tamanho, quality: x.qualidade, input_fidelity: 'high', output_format: 'jpeg' } : { type: 'image_generation' }],
    ...(comExtras ? { tool_choice: { type: 'image_generation' } } : {}),
  })
  const c = await responder(x, rota, (e) => x.http({ url: x.base + rota, method: 'POST', headers: auth(x.chave), json: corpo(e) }), true)
  const item = (c.output || []).find((o) => o && o.type === 'image_generation_call' && o.result)
  const img = item ? await imagemDe(item.result, x.http) : null
  if (!img) throw semImagem(textoDeResponses(c))
  return img
}

/** Acha a imagem na resposta do chat (formato OpenRouter, partes de conteúdo, data URL ou link no texto). */
export function imagemDoChat(c) {
  const msg = c?.choices?.[0]?.message || {}
  for (const im of msg.images || []) {
    const v = typeof im === 'string' ? im : im?.image_url?.url || im?.url || im?.b64_json
    if (v) return { valor: v }
  }
  let texto = ''
  if (Array.isArray(msg.content)) {
    for (const p of msg.content) {
      const v = p?.image_url?.url || (/image/.test(String(p?.type || '')) ? p.url || p.b64_json || p.image_base64 || p.data : null)
      if (v) return { valor: v }
      if (typeof p?.text === 'string') texto += p.text
    }
  } else if (typeof msg.content === 'string') texto = msg.content
  const dado = texto.match(/data:image\/[a-z0-9.+-]+;base64,[A-Za-z0-9+/=]+/i)
  if (dado) return { valor: dado[0] }
  const md = texto.match(/!\[[^\]]*\]\((https?:\/\/[^)\s]+)\)/)
  if (md) return { valor: md[1] }
  const link = texto.match(/https?:\/\/[^\s)"'<>]+?\.(?:png|jpe?g|webp)(?:\?[^\s)"'<>]*)?/i)
  if (link) return { valor: link[0] }
  return { valor: null, texto }
}

async function pedirChat(x) {
  const rota = '/chat/completions'
  const corpo = (comExtras) => ({
    model: x.modelo,
    messages: [
      {
        role: 'user',
        content: [
          { type: 'text', text: x.prompt },
          { type: 'image_url', image_url: { url: x.foto } },
        ],
      },
    ],
    ...(comExtras ? { modalities: ['image', 'text'] } : {}),
  })
  const c = await responder(x, rota, (e) => x.http({ url: x.base + rota, method: 'POST', headers: auth(x.chave), json: corpo(e) }), true)
  const { valor, texto } = imagemDoChat(c)
  const img = valor ? await imagemDe(valor, x.http) : null
  if (!img) throw semImagem(texto)
  return img
}

async function pedirGemini(x) {
  const { mime, base64 } = separarDataUrl(x.foto)
  const rota = `/models/${encodeURIComponent(x.modelo)}:generateContent`
  const corpo = {
    contents: [{ role: 'user', parts: [{ text: x.prompt }, { inlineData: { mimeType: mime, data: base64 } }] }],
    generationConfig: { responseModalities: ['TEXT', 'IMAGE'] },
  }
  const c = await responder(x, rota, () => x.http({ url: x.base + rota, method: 'POST', headers: { 'x-goog-api-key': x.chave }, json: corpo }), false)
  const partes = c?.candidates?.[0]?.content?.parts || []
  const p = partes.find((q) => q && (q.inlineData || q.inline_data))
  if (!p) {
    const motivo = c?.promptFeedback?.blockReason || c?.candidates?.[0]?.finishReason
    if (motivo && motivo !== 'STOP') throw new Error(`O Gemini não gerou a imagem (${motivo}). Tente outra foto ou outro pedido.`)
    throw semImagem(partes.map((q) => (q && q.text) || '').join(' '))
  }
  const d = p.inlineData || p.inline_data
  return `data:${d.mimeType || d.mime_type || 'image/png'};base64,${d.data}`
}

const JEITOS = { edits: pedirEdits, responses: pedirResponses, chat: pedirChat }

function prepararConexao(conexao, http) {
  if (dentroDoClaude()) throw new Error('Aqui dentro do Claude o app não pode se conectar a serviços externos. Use o app do iPhone/iPad ou a versão do seu domínio.')
  const con = conexao || {}
  const chave = limparChave(con.chave)
  if (!chave) throw new Error('Cadastre a chave da API em Configurações.')
  const servico = con.servico === 'gemini' ? 'gemini' : 'openai'
  const base = normalizarBase(con.baseUrl, servico)
  return { con, chave, servico, base, host: hostDe(base), http: http || httpPadrao() }
}

/**
 * Gera a imagem. conexao: { servico, baseUrl, chave, modelo, metodo, qualidade }; foto: data URL da referência;
 * proporcao: largura ÷ altura da foto. Retorna { dataUrl, metodo }.
 */
export async function gerarImagem({ conexao, prompt, foto, proporcao, http }) {
  const p = prepararConexao(conexao, http)
  const modelo = String(p.con.modelo || '').trim().replace(/^models\//, '')
  if (!modelo) throw new Error('Informe o modelo em Configurações.')
  if (!/^data:image\//i.test(String(foto || ''))) throw new Error('Escolha a foto da peça.')
  const x = { base: p.base, chave: p.chave, modelo, prompt: prompt || montarPedido(''), foto, tamanho: tamanhoPara(proporcao), qualidade: p.con.qualidade || 'high', http: p.http }
  try {
    if (p.servico === 'gemini') return { dataUrl: await pedirGemini(x), metodo: 'gemini' }
    const ordem = ordemDosJeitos(p.con.metodo, modelo)
    let ultimo = null
    for (const jeito of ordem) {
      try {
        return { dataUrl: await JEITOS[jeito](x), metodo: jeito }
      } catch (e) {
        if (!e.trocarJeito) throw e
        ultimo = e
      }
    }
    if (ordem.length > 1) {
      const dica = modeloDeImagem(modelo)
        ? 'Em Configurações → Avançado, escolha outro jeito de pedir a imagem.'
        : 'Use um modelo de imagem (ex.: gpt-image-1): em Configurações, toque em “Salvar e testar” para ver os modelos da sua chave.'
      const detalhe = !ultimo ? '' : ultimo.resposta ? `“${ultimo.resposta}”` : ultimo.message
      throw Object.assign(new Error(`O serviço não gerou imagem com o modelo “${modelo}”. ${dica}`), { detalhe })
    }
    throw ultimo
  } catch (e) {
    if (e && e.rede) throw new Error(mensagemRede(e, p.host))
    throw e
  }
}

/** Confere a chave e lista os modelos do serviço. Retorna { modelos, imagem } (os de imagem primeiro na tela). */
export async function testarConexao({ conexao, http }) {
  const p = prepararConexao(conexao, http)
  try {
    if (p.servico === 'gemini') {
      const rota = '/models'
      const r = await p.http({ url: `${p.base}${rota}?pageSize=1000`, headers: { 'x-goog-api-key': p.chave }, tempo: 30000 })
      const c = lerCorpo(r)
      if (r.status < 200 || r.status >= 300 || !Array.isArray(c.models)) throw erroHttp(r.status, c, { rota, modelo: '' })
      const lista = c.models.map((m) => ({ id: String(m?.name || '').replace(/^models\//, ''), metodos: m?.supportedGenerationMethods }))
      const imagem = lista.filter((m) => /image/i.test(m.id) && (!Array.isArray(m.metodos) || m.metodos.includes('generateContent'))).map((m) => m.id)
      return { modelos: [...new Set(lista.map((m) => m.id).filter(Boolean))].sort(), imagem: [...new Set(imagem)].sort() }
    }
    const rota = '/models'
    const r = await p.http({ url: p.base + rota, headers: auth(p.chave), tempo: 30000 })
    const c = lerCorpo(r)
    const lista = Array.isArray(c.data) ? c.data : Array.isArray(c.models) ? c.models : Array.isArray(c) ? c : null
    if (r.status < 200 || r.status >= 300 || !lista) throw erroHttp(r.status, c, { rota, modelo: '' })
    const modelos = [...new Set(lista.map((m) => String((m && typeof m === 'object' ? m.id || m.name : m) || '')).filter(Boolean))].sort()
    return { modelos, imagem: modelos.filter(modeloDeImagem) }
  } catch (e) {
    if (e && e.rede) throw new Error(mensagemRede(e, p.host))
    throw e
  }
}
