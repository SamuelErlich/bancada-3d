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

/**
 * Ordem dos jeitos de pedir a imagem. loja = endereço que não é o oficial da OpenAI (gateway/loja de chave).
 * Loja com gpt-image vai primeiro por /responses em fluxo: a loja repassa os avisos de andamento na hora e o
 * Cloudflare dela não corta a conexão parada em 100 s (no /images/edits ela só manda algo quando a imagem
 * fica pronta). Se a loja recusar logo de cara, cai na edição de imagem.
 */
export function ordemDosJeitos(metodo, modelo, loja = false) {
  if (metodo === 'edits' || metodo === 'responses' || metodo === 'chat') return [metodo]
  if (!modeloDeImagem(modelo)) return ['responses', 'chat']
  return loja && ehGptImage(modelo) ? ['responses', 'edits', 'chat'] : ['edits', 'chat']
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
  if (/event-stream/i.test(r.tipo || '') || /^(event|data):/m.test(t.slice(0, 300))) return lerSSE(t)
  try {
    return JSON.parse(t)
  } catch (e) {
    return { _texto: t }
  }
}

/**
 * Resposta em fluxo (SSE: linhas "event: ..." e "data: {...}"), como o new-api manda quando o pedido
 * vai com stream. Junta os eventos e devolve no formato normal: { data: [{ b64_json | url }] } com a
 * imagem PRONTA (as prévias não valem), o objeto do /responses, ou { error }. Fluxo que acaba sem
 * imagem e sem erro foi cortado no caminho: marca _cortado.
 */
export function lerSSE(texto) {
  let pronta = null
  let resposta = null
  let erro = null
  for (const linha of String(texto || '').split(/\r?\n/)) {
    if (!/^data:/.test(linha)) continue
    const d = linha.slice(5).trim()
    if (!d || d === '[DONE]') continue
    let j
    try {
      j = JSON.parse(d)
    } catch (e) {
      continue
    }
    const tipo = String((j && j.type) || '')
    if (j.error || tipo === 'error' || tipo === 'upstream_error' || tipo === 'response.failed') erro = j.error || j.response?.error || { message: j.message || tipo }
    else if (/\.completed$/.test(tipo) && (j.b64_json || j.url)) pronta = j
    else if ((tipo === 'response.completed' || tipo === 'response.done') && j.response) resposta = j.response
    else if (tipo === 'response.output_item.done' && j.item?.type === 'image_generation_call' && j.item.result) pronta = { b64_json: j.item.result }
    else if (!tipo && Array.isArray(j.data) && j.data[0]) pronta = j.data[0]
  }
  if (pronta) return { data: [{ b64_json: pronta.b64_json, url: pronta.url }] }
  if (resposta) return resposta
  if (erro) return { error: typeof erro === 'string' ? { message: erro } : erro }
  return { _texto: '', _cortado: true }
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
// parâmetro opcional recusado (vale repetir sem ele)
const PARAM_RECUSADO = /(input_fidelity|output_format|output_compression|quality|size|modalities|tool_choice|\bstream\b|partial_images|unknown parameter|unrecognized|unexpected|extra (inputs|fields)|not permitted|additional propert)/i
// parâmetros do fluxo (saem juntos)
const FLUXO = ['stream', 'partial_images']

// gateways (lojas de chave) costumam responder assim quando o plano não tem o modelo ou acabou o saldo
const SEM_MODELO = /(无可用渠道|no available channel|model_not_found|model not found|模型.{0,12}不存在|无权访问模型|not available for your (plan|group))/i
const SEM_SALDO = /(额度|余额|insufficient_quota|insufficient balance|quota exceeded|exceeded your current quota|saldo insuficiente)/i
// a loja desligou a geração de imagem no grupo (pacote) da chave; a chave em si funciona.
// Ex.: 403 "Image generation is not enabled for this group" (sub2api; a loja do usuário, um new-api, repassa).
// Pode valer só para a ferramenta de imagem com modelo de texto, com os modelos de imagem liberados.
const SEM_IMAGEM_NO_PACOTE = /(image generation is not (enabled|allowed|available)|not enabled for this group|(图片生成|生图|绘图).{0,10}(未开启|未启用|未开通|不支持|已禁用)|(未开启|未启用|未开通|不支持|禁止).{0,10}(图片生成|生图|绘图))/i
// OpenAI oficial: gpt-image pede a organização verificada (403)
const VERIFICAR_ORGANIZACAO = /(organization must be verified|verify organization)/i
// 403 que é mesmo problema na chave (vencida, desativada, inválida)
const CHAVE_RUIM = /(invalid|incorrect|expired|disabled|revoked|banned|suspended|inválid|expirad|desativad|bloquead|无效|过期|禁用)/i
// rota de imagens chamada com modelo de texto
const SO_MODELO_DE_IMAGEM = /requires an image model/i

function erroHttp(status, c, x) {
  const msg = mensagemDe(c)
  const det = msg ? ` (${msg})` : ''
  const codigo = String((c && c.error && c.error.code) || '')
  let texto
  let semModelo = false
  let semPermissao = false
  let semSaldo = false
  let chaveRuim = false
  if (status === 524 || (ehPagina(c) && /\b524\b|timeout occurred/i.test(c._texto))) {
    // Cloudflare na frente da loja corta a conexão parada por 100 s; a loja continua e cobra
    texto = 'A loja demorou mais de 100 segundos para responder e a conexão foi cortada no caminho (erro 524). A imagem pode ter sido gerada e cobrada mesmo assim: confira o saldo antes de tentar de novo. Se repetir, use a qualidade Média em Configurações → Avançado (fica mais rápida).'
  } else if (ehPagina(c) && status >= 500) texto = `O serviço está fora do ar ou demorou demais (erro ${status}). Tente de novo em instantes.`
  else if (ehPagina(c)) texto = 'O endereço respondeu com uma página da web, não com a API. Confira a Base URL (normalmente termina em /v1).'
  else if (SEM_IMAGEM_NO_PACOTE.test(msg)) {
    // com modelo de texto, a loja pode bloquear só a ferramenta de imagem e liberar os modelos de imagem
    texto =
      x.modelo && !modeloDeImagem(x.modelo)
        ? `A loja não libera gerar imagem com o modelo de texto “${x.modelo}”. Use um modelo de imagem da sua chave (ex.: gpt-image-2): em Configurações, toque em “Salvar e testar” e toque no modelo.${det}`
        : `A chave funciona, mas o pacote dela não tem geração de imagem liberada. Peça à loja onde você comprou a chave para liberar imagens no seu pacote (ou trocar por um pacote com imagem) e tente de novo.${det}`
    semPermissao = true
  } else if (x.modelo && (SEM_MODELO.test(msg) || codigo === 'model_not_found')) {
    texto = `O serviço não tem o modelo “${x.modelo}” disponível para a sua chave.${det}`
    semModelo = true
  } else if (SEM_SALDO.test(msg) || codigo === 'insufficient_quota') {
    texto = `Sem saldo na chave do serviço. Confira a sua conta.${det}`
    semSaldo = true
  } else if (VERIFICAR_ORGANIZACAO.test(msg)) {
    texto = 'A OpenAI pede para verificar a sua organização antes de usar este modelo de imagem: entre em platform.openai.com → Settings → Organization → General e toque em “Verify Organization”. Depois de verificar, a liberação pode levar uns 15 minutos.'
    semPermissao = true
  } else if (status === 401 || (status === 403 && CHAVE_RUIM.test(msg))) {
    texto = `A chave foi recusada pelo serviço. Confira se ela está certa, ativa e com saldo.${det}`
    chaveRuim = true
  } else if (status === 403) {
    texto = `A sua chave não tem permissão para este pedido no serviço. Confira com a loja ou no painel do serviço se o seu plano inclui este recurso.${det}`
    semPermissao = true
  } else if (status === 402) texto = `Sem saldo no serviço. Confira a sua conta.${det}`
  else if (status === 404 && x.modelo && /model/i.test(msg) && !/(url|endpoint|route|rota)/i.test(msg)) {
    texto = `O serviço não tem o modelo “${x.modelo}”.${det}`
    semModelo = true
  }
  else if (status === 404) texto = `O serviço não tem este endereço (${x.rota}). Confira a Base URL.${det}`
  else if (status === 413) texto = 'A foto ficou grande demais para o serviço. Tente uma foto menor.'
  else if (status === 429) texto = `Limite de uso ou saldo esgotado no serviço. Espere um pouco ou confira o saldo.${det}`
  else if (status >= 500) texto = `O serviço teve um problema (erro ${status}). Tente de novo em instantes.${det}`
  else if (SO_MODELO_DE_IMAGEM.test(msg)) texto = `Esse jeito de pedir (edição de imagem) só aceita modelo de imagem (ex.: gpt-image-2). Escolha um modelo de imagem ou deixe “Como pedir a imagem” no Automático.${det}`
  else if (x.modelo && /model/i.test(msg) && /(not|invalid|unknown|unsupported|não)/i.test(msg)) texto = `O serviço não aceitou o modelo “${x.modelo}”.${det}`
  else texto = msg || `O serviço recusou o pedido (erro ${status}).`
  const e = new Error(texto)
  e.status = status
  e.trocarJeito = !semModelo && !semPermissao && ([404, 405, 415, 501].includes(status) || ((status === 400 || status === 422 || status < 300) && RECUSA_DE_ROTA.test(msg)))
  // recusado na hora, antes de gerar (nada foi cobrado): dá para tentar outro jeito sem pagar duas vezes
  e.recusaRapida = [400, 403, 404, 405, 415, 422, 501].includes(status) && !semModelo && !semSaldo && !chaveRuim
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
  if (e.rede === 'tempo') return 'O serviço demorou demais para responder (a imagem pode ter sido cobrada mesmo assim). Tente de novo.'
  const d = e.detalhe ? ` (${String(e.detalhe).slice(0, 140)})` : ''
  if (/App Transport|secure connection|conexão segura/i.test(e.detalhe || '')) return `O endereço precisa começar com https://.${d}`
  if (plataforma.nativo) return `Não foi possível conectar a ${host}. Confira a Base URL e a internet.${d}`
  return `Não foi possível conectar a ${host}. Confira a Base URL e a internet. Se estiver tudo certo, o serviço pode não aceitar pedidos feitos pelo navegador (no app do iPhone/iPad isso não acontece).`
}

/**
 * Faz o pedido com os parâmetros opcionais (lista de nomes) e, se o serviço recusar algum, repete sem ele:
 * tira os que a mensagem cita; recusa genérica tira primeiro os de qualidade (mantém o fluxo) e depois o
 * fluxo. Recusa de parâmetro é rápida e não é cobrada. No máximo 3 repetições.
 */
async function responder(x, rota, pedir, opcionais = []) {
  let ativos = [...opcionais]
  let r = await pedir(ativos)
  let c = lerCorpo(r)
  for (let i = 0; i < 3 && ativos.length && (r.status === 400 || r.status === 422); i++) {
    const msg = mensagemDe(c)
    if (!PARAM_RECUSADO.test(msg)) break
    const citados = ativos.filter((p) => new RegExp(`\\b${p}\\b`, 'i').test(msg))
    const qualidade = ativos.filter((p) => !FLUXO.includes(p))
    let tirar = citados.length ? citados : qualidade.length ? qualidade : ativos
    if (tirar.some((p) => FLUXO.includes(p))) tirar = tirar.concat(FLUXO)
    ativos = ativos.filter((p) => !tirar.includes(p))
    r = await pedir(ativos)
    c = lerCorpo(r)
  }
  if (c && c._cortado) {
    throw Object.assign(new Error('A conexão terminou antes de a imagem ficar pronta (a loja pode ter cobrado mesmo assim). Tente de novo.'), { status: r.status })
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
  // gpt-image: qualidade e tamanho escolhidos, e em fluxo (stream) com 2 prévias. Imagem em alta demora
  // mais de 100 s, e loja atrás do Cloudflare corta a conexão parada nesse tempo (erro 524); no fluxo os
  // dados vão chegando e a conexão fica de pé até a imagem ficar pronta.
  const extras = ehGptImage(x.modelo)
    ? { size: x.tamanho, quality: x.qualidade, input_fidelity: 'high', output_format: 'jpeg', stream: 'true', partial_images: '2' }
    : {}
  const rota = '/images/edits'
  const pedir = (ativos) =>
    x.http({
      url: x.base + rota,
      method: 'POST',
      headers: auth(x.chave),
      campos: [
        { nome: 'model', valor: x.modelo },
        { nome: 'prompt', valor: x.prompt },
        ...ativos.map((nome) => ({ nome, valor: extras[nome] })),
        { nome: 'image', arquivo: { base64, tipo: mime, nome: `produto.${ext}` } },
      ],
    })
  const c = await responder(x, rota, pedir, Object.keys(extras))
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
  // em fluxo (stream) com 2 prévias: os avisos de andamento vão chegando e a conexão não fica parada.
  // Modelo de imagem (gpt-image-2) vai como modelo e na ferramenta (lojas tipo sub2api trocam por um
  // modelo de texto com a ferramenta de imagem).
  const imagemNoModelo = modeloDeImagem(x.modelo)
  const daFerramenta = { size: x.tamanho, quality: x.qualidade, input_fidelity: 'high', output_format: 'jpeg', partial_images: 2 }
  const corpo = (ativos) => {
    const ferramenta = { type: 'image_generation' }
    if (imagemNoModelo) ferramenta.model = x.modelo
    for (const p of ativos) if (p in daFerramenta) ferramenta[p] = daFerramenta[p]
    return {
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
      tools: [ferramenta],
      ...(ativos.includes('tool_choice') ? { tool_choice: { type: 'image_generation' } } : {}),
      ...(ativos.includes('stream') ? { stream: true } : {}),
    }
  }
  const c = await responder(x, rota, (a) => x.http({ url: x.base + rota, method: 'POST', headers: auth(x.chave), json: corpo(a) }), [...Object.keys(daFerramenta), 'tool_choice', 'stream'])
  const item = (c.output || []).find((o) => o && o.type === 'image_generation_call' && o.result)
  const pronta = Array.isArray(c.data) && c.data[0] ? c.data[0].b64_json || c.data[0].url : null
  const bruto = item ? item.result : pronta
  const img = bruto ? await imagemDe(bruto, x.http) : null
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
  const corpo = (ativos) => ({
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
    ...(ativos.includes('modalities') ? { modalities: ['image', 'text'] } : {}),
  })
  const c = await responder(x, rota, (a) => x.http({ url: x.base + rota, method: 'POST', headers: auth(x.chave), json: corpo(a) }), ['modalities'])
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
  const c = await responder(x, rota, () => x.http({ url: x.base + rota, method: 'POST', headers: { 'x-goog-api-key': x.chave }, json: corpo }))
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
    const loja = p.base !== servicoDe('openai').baseUrl
    const ordem = ordemDosJeitos(p.con.metodo, modelo, loja)
    let ultimo = null
    for (const jeito of ordem) {
      try {
        return { dataUrl: await JEITOS[jeito](x), metodo: jeito }
      } catch (e) {
        // modelo de imagem recusado no /responses antes de gerar: tenta a edição de imagem
        const recusouAntes = jeito === 'responses' && modeloDeImagem(modelo) && e.recusaRapida
        if (!e.trocarJeito && !recusouAntes) throw e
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

// modelos cujo serviço de origem sempre recusa pedido sem texto (dá para consultar sem gerar)
const SONDAVEL = /^(gpt-image|chatgpt-image|dall-?e)/i

/**
 * Consulta grátis se a chave pode gerar imagem: manda um pedido de imagem SEM TEXTO e com tamanho
 * inválido, que o serviço recusa sem gerar nem cobrar. Só a resposta clara conta: 'bloqueada' (a loja
 * desligou imagem no pacote), 'sem-modelo' (modelo de imagem fora do plano) ou 'verificar' (OpenAI pede
 * verificar a organização). Qualquer outra resposta (ex.: "prompt is required") volta '': não dá para
 * afirmar nada.
 */
async function sondarImagem(p, modelo) {
  try {
    // texto vazio e tamanho inválido: dois motivos para recusar antes de gerar (o new-api, por exemplo,
    // não confere o texto e repassa o pedido para trás)
    const r = await p.http({ url: p.base + '/images/generations', method: 'POST', headers: auth(p.chave), json: { model: modelo, prompt: '', size: '1x1' }, tempo: 20000 })
    if (r.status >= 200 && r.status < 300) return ''
    const c = lerCorpo(r)
    const msg = mensagemDe(c)
    if (SEM_IMAGEM_NO_PACOTE.test(msg)) return 'bloqueada'
    if (SEM_MODELO.test(msg) || String((c && c.error && c.error.code) || '') === 'model_not_found') return 'sem-modelo'
    if (VERIFICAR_ORGANIZACAO.test(msg)) return 'verificar'
    return ''
  } catch (e) {
    return ''
  }
}

/**
 * Confere a chave e lista os modelos do serviço. Retorna { modelos, imagem, permissaoImagem, modeloSondado }
 * (os de imagem primeiro na tela; permissaoImagem: 'bloqueada' | 'sem-modelo' | 'verificar' | '').
 */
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
    const imagem = modelos.filter(modeloDeImagem)
    const escolhido = String(p.con.modelo || '').trim()
    const modeloSondado = [escolhido, ...imagem].find((m) => imagem.includes(m) && SONDAVEL.test(m)) || ''
    const permissaoImagem = modeloSondado ? await sondarImagem(p, modeloSondado) : ''
    return { modelos, imagem, permissaoImagem, modeloSondado }
  } catch (e) {
    if (e && e.rede) throw new Error(mensagemRede(e, p.host))
    throw e
  }
}
