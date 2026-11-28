// Testes de Imagens com IA: endereço (Base URL), jeitos de pedir a imagem, leitura das respostas, mensagens de erro,
// teste de conexão e a conexão nativa do iPhone/iPad (rode com: npm test)
import assert from 'node:assert/strict'

// chave guardada no aparelho (localStorage de mentira)
const guardado = new Map()
globalThis.localStorage = {
  getItem: (k) => (guardado.has(k) ? guardado.get(k) : null),
  setItem: (k, v) => guardado.set(k, String(v)),
  removeItem: (k) => guardado.delete(k),
}

const ia = await import('../src/lib/ia.js')
const { criarHttpNativo } = await import('../src/lib/httpNativo.js')
const {
  PROMPT_PADRAO,
  conexaoSalva,
  gerarImagem,
  gravarChave,
  imagemDoChat,
  lerChave,
  limparChave,
  modeloDeImagem,
  montarPedido,
  normalizarBase,
  ordemDosJeitos,
  tamanhoPara,
  testarConexao,
  textoDaCena,
} = ia

// ---------- Endereço, chave e escolhas ----------
assert.equal(normalizarBase('', 'openai'), 'https://api.openai.com/v1')
assert.equal(normalizarBase('', 'gemini'), 'https://generativelanguage.googleapis.com/v1beta')
assert.equal(normalizarBase('https://gpt.teamsoclo.site/v1', 'openai'), 'https://gpt.teamsoclo.site/v1')
assert.equal(normalizarBase('https://gpt.teamsoclo.site', 'openai'), 'https://gpt.teamsoclo.site/v1')
assert.equal(normalizarBase('gpt.teamsoclo.site/v1/', 'openai'), 'https://gpt.teamsoclo.site/v1')
assert.equal(normalizarBase('  https://loja.com/v1/chat/completions  ', 'openai'), 'https://loja.com/v1')
assert.equal(normalizarBase('https://loja.com/v1/images/edits', 'openai'), 'https://loja.com/v1')
assert.equal(normalizarBase('https://loja.com/api/openai/v1/models', 'openai'), 'https://loja.com/api/openai/v1')
assert.equal(normalizarBase('https://proxy.com', 'gemini'), 'https://proxy.com/v1beta')
assert.equal(normalizarBase('https://proxy.com/v1beta/models/gemini-2.5-flash-image:generateContent', 'gemini'), 'https://proxy.com/v1beta')

assert.equal(limparChave('  sk-abc 123\n'), 'sk-abc123')
assert.equal(limparChave('Bearer sk-xyz'), 'sk-xyz')
assert.equal(limparChave('sk-​zero﻿'), 'sk-zero')

assert.ok(modeloDeImagem('gpt-image-1') && modeloDeImagem('dall-e-3') && modeloDeImagem('google/gemini-2.5-flash-image') && modeloDeImagem('flux-kontext-pro'))
assert.ok(!modeloDeImagem('gpt-6-sol') && !modeloDeImagem('claude-sonnet-5'))
assert.deepEqual(ordemDosJeitos('auto', 'gpt-image-1'), ['edits', 'chat'])
assert.deepEqual(ordemDosJeitos('auto', 'gpt-6-sol'), ['responses', 'chat'])
assert.deepEqual(ordemDosJeitos('chat', 'gpt-image-1'), ['chat'])
assert.equal(tamanhoPara(3 / 4), '1024x1536')
assert.equal(tamanhoPara(4 / 3), '1536x1024')
assert.equal(tamanhoPara(1), '1024x1024')
assert.equal(tamanhoPara(NaN), '1024x1024')

assert.ok(PROMPT_PADRAO.startsWith('Fundo branco, qualidade extrema'))
assert.ok(PROMPT_PADRAO.includes('Não alterar o tamanho da peça.'))
assert.ok(PROMPT_PADRAO.includes('melhorar as soldas do produto'))
assert.ok(montarPedido('', 'Polvo roxo').includes('(Polvo roxo)') && montarPedido('', '').endsWith(PROMPT_PADRAO))
assert.ok(textoDaCena('sobre uma mesa').startsWith('Coloque o produto sobre uma mesa.'))

// chave por serviço, no aparelho
gravarChave('openai', ' sk-loja \n')
assert.equal(lerChave('openai'), 'sk-loja')
// configuração antiga (sem versão): usa o serviço que tem chave
assert.equal(conexaoSalva({ ia: { provedor: 'gemini' } }).servico, 'openai')
guardado.clear()
gravarChave('gemini', 'AIza-1')
assert.equal(conexaoSalva({ ia: { provedor: 'gemini' } }).servico, 'gemini')
guardado.clear()
const salva = conexaoSalva({ ia: { versao: 2, provedor: 'openai', baseUrlOpenai: 'gpt.teamsoclo.site', modeloOpenai: 'gpt-image-1', metodoOpenai: 'xyz', qualidade: 'medium' } })
assert.equal(salva.baseUrl, 'https://gpt.teamsoclo.site/v1')
assert.equal(salva.metodo, 'auto')
assert.equal(salva.qualidade, 'medium')
assert.equal(salva.chave, '')

// ---------- Servidor de mentira ----------
const FOTO = 'data:image/jpeg;base64,' + Buffer.from('foto-da-peca').toString('base64')
const PNG = 'iVBORw0KGgo' + 'A'.repeat(200)
const JPG = '/9j/' + 'B'.repeat(200)

/** http falso: cada resposta da fila atende um pedido; guarda os pedidos feitos. */
function falso(respostas) {
  const pedidos = []
  const http = async (req) => {
    pedidos.push(req)
    const r = respostas.shift()
    if (!r) throw new Error('pedido a mais: ' + req.url)
    if (r.rede) throw Object.assign(new Error(r.detalhe || 'falha'), { rede: r.rede, detalhe: r.detalhe || '' })
    return { status: r.status ?? 200, tipo: r.tipo ?? 'application/json', dados: typeof r.corpo === 'string' ? r.corpo : JSON.stringify(r.corpo ?? {}) }
  }
  return { http, pedidos }
}

const conexao = (extra = {}) => ({ servico: 'openai', baseUrl: 'https://gpt.teamsoclo.site/v1', chave: 'sk-teste', modelo: 'gpt-image-1', metodo: 'auto', qualidade: 'high', ...extra })
const campo = (req, nome) => (req.campos || []).find((c) => c.nome === nome)

async function erroDe(promessa) {
  try {
    await promessa
  } catch (e) {
    return e
  }
  assert.fail('deveria ter dado erro')
}

// 1) Modelo de imagem: /images/edits (multipart), foto em pé → 1024x1536, qualidade alta, fidelidade alta
{
  const { http, pedidos } = falso([{ corpo: { data: [{ b64_json: JPG }] } }])
  const r = await gerarImagem({ conexao: conexao(), prompt: montarPedido(PROMPT_PADRAO, 'Polvo'), foto: FOTO, proporcao: 0.75, http })
  assert.equal(r.metodo, 'edits')
  assert.ok(r.dataUrl.startsWith('data:image/jpeg;base64,/9j/'))
  const q = pedidos[0]
  assert.equal(q.url, 'https://gpt.teamsoclo.site/v1/images/edits')
  assert.equal(q.method, 'POST')
  assert.equal(q.headers.Authorization, 'Bearer sk-teste')
  assert.equal(campo(q, 'model').valor, 'gpt-image-1')
  assert.ok(campo(q, 'prompt').valor.includes('Fundo branco'))
  assert.equal(campo(q, 'size').valor, '1024x1536')
  assert.equal(campo(q, 'quality').valor, 'high')
  assert.equal(campo(q, 'input_fidelity').valor, 'high')
  assert.equal(campo(q, 'image').arquivo.tipo, 'image/jpeg')
  assert.equal(campo(q, 'image').arquivo.base64, Buffer.from('foto-da-peca').toString('base64'))
}

// 2) Serviço recusa um parâmetro opcional: repete uma vez só com o essencial
{
  const { http, pedidos } = falso([{ status: 400, corpo: { error: { message: "Unknown parameter: 'input_fidelity'." } } }, { corpo: { data: [{ b64_json: PNG }] } }])
  const r = await gerarImagem({ conexao: conexao(), foto: FOTO, proporcao: 1, http })
  assert.ok(r.dataUrl.startsWith('data:image/png;base64,'))
  assert.equal(pedidos.length, 2)
  assert.ok(!campo(pedidos[1], 'input_fidelity') && !campo(pedidos[1], 'size') && campo(pedidos[1], 'image'))
}

// 3) Modelo de texto (gpt-6-sol): ferramenta de imagem em /responses
{
  const { http, pedidos } = falso([{ corpo: { output: [{ type: 'reasoning' }, { type: 'image_generation_call', result: PNG }] } }])
  const r = await gerarImagem({ conexao: conexao({ modelo: 'gpt-6-sol' }), foto: FOTO, proporcao: 1.4, http })
  assert.equal(r.metodo, 'responses')
  const q = pedidos[0]
  assert.equal(q.url, 'https://gpt.teamsoclo.site/v1/responses')
  assert.equal(q.json.model, 'gpt-6-sol')
  assert.equal(q.json.tools[0].type, 'image_generation')
  assert.equal(q.json.tools[0].size, '1536x1024')
  assert.deepEqual(q.json.tool_choice, { type: 'image_generation' })
  assert.equal(q.json.input[0].content[1].image_url, FOTO)
}

// 4) /responses não existe no serviço → tenta o chat (formato OpenRouter)
{
  const { http, pedidos } = falso([{ status: 404, corpo: { error: { message: 'Invalid URL (POST /v1/responses)' } } }, { corpo: { choices: [{ message: { content: '', images: [{ type: 'image_url', image_url: { url: 'data:image/png;base64,' + PNG } }] } }] } }])
  const r = await gerarImagem({ conexao: conexao({ modelo: 'gpt-6-sol' }), foto: FOTO, http })
  assert.equal(r.metodo, 'chat')
  assert.equal(pedidos[1].url, 'https://gpt.teamsoclo.site/v1/chat/completions')
  assert.deepEqual(pedidos[1].json.modalities, ['image', 'text'])
  assert.equal(pedidos[1].json.messages[0].content[1].image_url.url, FOTO)
}

// 5) Nenhum jeito devolve imagem → mensagem clara (modelo de texto) com a resposta do serviço no detalhe
{
  const { http } = falso([{ status: 404, corpo: { error: { message: 'Not Found' } } }, { corpo: { choices: [{ message: { content: 'Desculpe, não consigo gerar imagens.' } }] } }])
  const e = await erroDe(gerarImagem({ conexao: conexao({ modelo: 'gpt-6-sol' }), foto: FOTO, http }))
  assert.ok(e.message.includes('não gerou imagem com o modelo “gpt-6-sol”'), e.message)
  assert.ok(e.message.includes('modelo de imagem'), e.message)
  assert.ok(e.detalhe.includes('não consigo gerar imagens'), e.detalhe)
}

// 6) Chave recusada: avisa e não fica tentando outros jeitos
{
  const { http, pedidos } = falso([{ status: 401, corpo: { error: { message: 'Invalid token' } } }])
  const e = await erroDe(gerarImagem({ conexao: conexao(), foto: FOTO, http }))
  assert.ok(e.message.startsWith('A chave foi recusada'), e.message)
  assert.equal(pedidos.length, 1)
}

// 7) Base URL apontando para o site (página da web)
{
  const { http } = falso([{ tipo: 'text/html', corpo: '<!DOCTYPE html><html><body>Painel</body></html>' }])
  const e = await erroDe(gerarImagem({ conexao: conexao({ metodo: 'edits' }), foto: FOTO, http }))
  assert.ok(e.message.includes('página da web'), e.message)
}

// 8) Sem conexão e tempo esgotado
{
  const { http } = falso([{ rede: 'falha', detalhe: 'Failed to fetch' }])
  const e = await erroDe(gerarImagem({ conexao: conexao(), foto: FOTO, http }))
  assert.ok(e.message.startsWith('Não foi possível conectar a gpt.teamsoclo.site'), e.message)
  const t = falso([{ rede: 'tempo' }])
  const e2 = await erroDe(gerarImagem({ conexao: conexao(), foto: FOTO, http: t.http }))
  assert.ok(e2.message.includes('demorou demais'), e2.message)
}

// 9) Resposta com link da imagem: o app baixa
{
  const { http, pedidos } = falso([
    { corpo: { data: [{ url: 'https://cdn.loja.com/img/123.png' }] } },
    { tipo: 'image/png', corpo: PNG },
  ])
  const r = await gerarImagem({ conexao: conexao(), foto: FOTO, http })
  assert.equal(r.dataUrl, 'data:image/png;base64,' + PNG)
  assert.equal(pedidos[1].url, 'https://cdn.loja.com/img/123.png')
  assert.equal(pedidos[1].binario, true)
}

// 10) Loja sem o modelo no plano (gateway new-api): diz isso e não troca de jeito
{
  const { http, pedidos } = falso([{ status: 503, corpo: { error: { message: '当前分组 default 下对于模型 gpt-image-1 无可用渠道', type: 'new_api_error' } } }])
  const e = await erroDe(gerarImagem({ conexao: conexao(), foto: FOTO, http }))
  assert.ok(e.message.includes('não tem o modelo “gpt-image-1” disponível'), e.message)
  assert.equal(pedidos.length, 1)
}

// 11) Sem saldo
{
  const { http } = falso([{ status: 403, corpo: { error: { message: '用户额度不足, 剩余额度: $0.00' } } }])
  const e = await erroDe(gerarImagem({ conexao: conexao(), foto: FOTO, http }))
  assert.ok(e.message.startsWith('Sem saldo'), e.message)
}

// 12) Google Gemini
{
  const { http, pedidos } = falso([{ corpo: { candidates: [{ content: { parts: [{ text: 'ok' }, { inlineData: { mimeType: 'image/png', data: PNG } }] } }] } }])
  const r = await gerarImagem({ conexao: { servico: 'gemini', baseUrl: '', chave: 'AIza-x', modelo: 'gemini-2.5-flash-image' }, foto: FOTO, http })
  assert.equal(r.metodo, 'gemini')
  assert.equal(r.dataUrl, 'data:image/png;base64,' + PNG)
  assert.equal(pedidos[0].url, 'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-image:generateContent')
  assert.equal(pedidos[0].headers['x-goog-api-key'], 'AIza-x')
  assert.equal(pedidos[0].json.contents[0].parts[1].inlineData.mimeType, 'image/jpeg')
  const b = falso([{ corpo: { promptFeedback: { blockReason: 'SAFETY' } } }])
  const e = await erroDe(gerarImagem({ conexao: { servico: 'gemini', chave: 'k', modelo: 'gemini-2.5-flash-image' }, foto: FOTO, http: b.http }))
  assert.ok(e.message.includes('SAFETY'))
}

// 13) Imagem dentro do texto do chat (data URL em markdown ou link)
assert.equal(imagemDoChat({ choices: [{ message: { content: 'Pronto ![img](data:image/png;base64,' + PNG + ')' } }] }).valor, 'data:image/png;base64,' + PNG)
assert.equal(imagemDoChat({ choices: [{ message: { content: 'Aqui: ![foto](https://x.com/a.webp)' } }] }).valor, 'https://x.com/a.webp')
assert.equal(imagemDoChat({ choices: [{ message: { content: [{ type: 'text', text: 'oi' }, { type: 'image_url', image_url: { url: 'https://x.com/b.png' } }] } }] }).valor, 'https://x.com/b.png')
assert.equal(imagemDoChat({ choices: [{ message: { content: 'sem imagem' } }] }).valor, null)

// 14) Faltando chave ou foto
assert.ok((await erroDe(gerarImagem({ conexao: conexao({ chave: '' }), foto: FOTO, http: falso([]).http }))).message.includes('Configurações'))
assert.ok((await erroDe(gerarImagem({ conexao: conexao(), foto: null, http: falso([]).http }))).message.includes('foto'))

// ---------- Salvar e testar (lista de modelos) ----------
{
  const { http, pedidos } = falso([{ corpo: { object: 'list', data: [{ id: 'gpt-6-sol' }, { id: 'gpt-image-1' }, { id: 'claude-sonnet-5' }, { id: 'dall-e-3' }, { id: 'gpt-6-sol' }] } }])
  const r = await testarConexao({ conexao: conexao(), http })
  assert.equal(pedidos[0].url, 'https://gpt.teamsoclo.site/v1/models')
  assert.equal(pedidos[0].headers.Authorization, 'Bearer sk-teste')
  assert.deepEqual(r.modelos, ['claude-sonnet-5', 'dall-e-3', 'gpt-6-sol', 'gpt-image-1'])
  assert.deepEqual(r.imagem, ['dall-e-3', 'gpt-image-1'])
}
{
  const { http } = falso([{ corpo: { models: [{ name: 'models/gemini-2.5-flash', supportedGenerationMethods: ['generateContent'] }, { name: 'models/gemini-2.5-flash-image', supportedGenerationMethods: ['generateContent'] }, { name: 'models/imagen-4.0', supportedGenerationMethods: ['predict'] }] } }])
  const r = await testarConexao({ conexao: { servico: 'gemini', chave: 'k' }, http })
  assert.deepEqual(r.imagem, ['gemini-2.5-flash-image'])
  assert.equal(r.modelos.length, 3)
}
{
  const { http } = falso([{ status: 401, corpo: { error: { message: 'Incorrect API key provided' } } }])
  assert.ok((await erroDe(testarConexao({ conexao: conexao(), http }))).message.startsWith('A chave foi recusada'))
  const p = falso([{ status: 404, tipo: 'text/plain', corpo: 'Not Found' }])
  assert.ok((await erroDe(testarConexao({ conexao: conexao(), http: p.http }))).message.includes('Confira a Base URL'))
  const q = falso([{ status: 404, corpo: { error: { message: 'Invalid URL (GET /v1/models)' } } }])
  const eq = await erroDe(testarConexao({ conexao: conexao(), http: q.http }))
  assert.ok(eq.message.includes('Confira a Base URL') && !eq.message.includes('“”'), eq.message)
  // geração: 404 dizendo que o modelo não existe
  const g = falso([{ status: 404, corpo: { error: { message: 'The model `gpt-image-9` does not exist' } } }])
  const eg = await erroDe(gerarImagem({ conexao: conexao({ modelo: 'gpt-image-9', metodo: 'edits' }), foto: FOTO, http: g.http }))
  assert.ok(eg.message.startsWith('O serviço não tem o modelo “gpt-image-9”'), eg.message)
  // no automático, modelo inexistente não fica tentando outro jeito
  const g2 = falso([{ status: 404, corpo: { error: { message: 'The model `gpt-image-9` does not exist' } } }])
  await erroDe(gerarImagem({ conexao: conexao({ modelo: 'gpt-image-9' }), foto: FOTO, http: g2.http }))
  assert.equal(g2.pedidos.length, 1)
}

// ---------- Conexão nativa do iPhone/iPad (CapacitorHttp) ----------
{
  const chamadas = []
  const plugin = {
    async request(o) {
      chamadas.push(o)
      if (o.url.includes('erro-tempo')) throw new Error('The request timed out.')
      if (o.url.includes('erro-rede')) throw new Error('A server with the specified hostname could not be found.')
      return { status: 200, headers: { 'content-type': 'application/json; charset=utf-8' }, data: { ok: true } }
    },
  }
  const http = criarHttpNativo(plugin)
  const r = await http({ url: 'https://x.com/v1/responses', method: 'POST', headers: { Authorization: 'Bearer k' }, json: { a: 1 } })
  assert.deepEqual(r, { status: 200, tipo: 'application/json; charset=utf-8', dados: { ok: true } })
  assert.equal(chamadas[0].data, '{"a":1}')
  assert.equal(chamadas[0].headers['Content-Type'], 'application/json')
  assert.equal(chamadas[0].headers.Authorization, 'Bearer k')
  assert.equal(chamadas[0].readTimeout, 300000)
  assert.equal(chamadas[0].connectTimeout, undefined)
  assert.equal(chamadas[0].responseType, 'text')

  await http({ url: 'https://x.com/v1/images/edits', method: 'POST', campos: [{ nome: 'model', valor: 'gpt-image-1' }, { nome: 'image', arquivo: { base64: 'QUJD', tipo: 'image/jpeg', nome: 'produto.jpg' } }] })
  const m = chamadas[1]
  assert.equal(m.dataType, 'formData')
  assert.equal(m.headers['Content-Type'], 'multipart/form-data')
  assert.deepEqual(m.data, [
    { key: 'model', type: 'string', value: 'gpt-image-1' },
    { key: 'image', type: 'base64File', value: 'QUJD', fileName: 'produto.jpg', contentType: 'image/jpeg' },
  ])

  await http({ url: 'https://cdn.x.com/a.png', binario: true, tempo: 120000 })
  assert.equal(chamadas[2].responseType, 'blob')
  assert.equal(chamadas[2].readTimeout, 120000)

  const et = await erroDe(http({ url: 'https://erro-tempo' }))
  assert.equal(et.rede, 'tempo')
  const er = await erroDe(http({ url: 'https://erro-rede' }))
  assert.equal(er.rede, 'falha')
  assert.ok(er.detalhe.includes('hostname'))

  // de ponta a ponta: o motor de IA usando a conexão nativa (multipart sai no formato do plugin)
  const fim = criarHttpNativo({
    async request(o) {
      chamadas.push(o)
      return { status: 200, headers: { 'content-type': 'application/json' }, data: { data: [{ b64_json: JPG }] } }
    },
  })
  const g = await gerarImagem({ conexao: conexao(), foto: FOTO, proporcao: 1, http: fim })
  assert.ok(g.dataUrl.startsWith('data:image/jpeg;base64,'))
  const ultimo = chamadas[chamadas.length - 1]
  assert.equal(ultimo.url, 'https://gpt.teamsoclo.site/v1/images/edits')
  assert.equal(ultimo.dataType, 'formData')
  assert.ok(ultimo.data.some((x) => x.key === 'image' && x.type === 'base64File' && x.contentType === 'image/jpeg'))
}

console.log('Imagens com IA: todos os testes passaram.')
