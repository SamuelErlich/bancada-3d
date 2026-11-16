// Financeiro: vendas (pedidos e vendas presenciais), recebimentos, caixa por dia e por forma de pagamento,
// contas a receber e lucro estimado por período, e a planilha para o Excel (e para a contabilidade).
import { novoLivro } from './excel.js'
import { precificar } from './pricing.js'
import { MEIOS_PAGAMENTO } from './defaults.js'
import { diffDias, fmtData, hojeISO, isoDe, n0, numeroDoc, round2 } from './format.js'
import { atrasado, etapaVisivel, recebidoPedido, rotuloEtapa, saldoPedido, statusOrcamento, subtotalItens, totalOrcamento, validadeOrcamento } from './negocio.js'
import { codigoVenda, dataDevolucao, dinheiroEntrou, estornosDe, horaVenda, nomeCliente, parcelasDe, resumoPagamentos, situacaoVenda, vendaAconteceu } from './vendas.js'

export const PERIODOS = [
  { valor: 'mes', rotulo: 'Este mês' },
  { valor: 'mes-passado', rotulo: 'Mês passado' },
  { valor: '3meses', rotulo: 'Últimos 3 meses' },
  { valor: 'ano', rotulo: 'Este ano' },
  { valor: 'tudo', rotulo: 'Tudo' },
  { valor: 'datas', rotulo: 'Escolher datas' },
]

const MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez']
const SEM_MEIO = 'Não informado'

/** { de, ate } em ISO (null = sem limite). */
export function intervaloDe(periodo, de, ate) {
  const [y, m] = hojeISO().split('-').map(Number)
  const primeiro = (yy, mm) => isoDe(new Date(yy, mm - 1, 1))
  const ultimo = (yy, mm) => isoDe(new Date(yy, mm, 0))
  switch (periodo) {
    case 'mes':
      return { de: primeiro(y, m), ate: ultimo(y, m) }
    case 'mes-passado':
      return { de: primeiro(y, m - 1), ate: ultimo(y, m - 1) }
    case '3meses':
      return { de: primeiro(y, m - 2), ate: ultimo(y, m) }
    case 'ano':
      return { de: `${y}-01-01`, ate: `${y}-12-31` }
    case 'datas': {
      const a = de || null
      const b = ate || null
      return a && b && a > b ? { de: b, ate: a } : { de: a, ate: b }
    }
    default:
      return { de: null, ate: null }
  }
}

export function rotuloIntervalo({ de, ate }) {
  if (de && ate) return `${fmtData(de)} a ${fmtData(ate)}`
  if (de) return `a partir de ${fmtData(de)}`
  if (ate) return `até ${fmtData(ate)}`
  return 'todo o período'
}

export function rotuloMes(chave) {
  const [y, m] = String(chave).split('-').map(Number)
  return `${MESES[m - 1] || '?'}/${y}`
}

function dataDoPedido(p) {
  return Number.isFinite(p.criadoEm) ? isoDe(new Date(p.criadoEm)) : null
}

function dataDaVenda(v) {
  return v.data || (Number.isFinite(v.criadoEm) ? isoDe(new Date(v.criadoEm)) : null)
}

function entregueEm(p) {
  if (p.cancelado || p.etapa !== 'entregue') return null
  const h = [...(p.historico || [])].reverse().find((x) => x.para === 'entregue' && Number.isFinite(x.em))
  return h ? isoDe(new Date(h.em)) : null
}

/** Custo de uma unidade: o guardado na venda; para vendas antigas, o cálculo atual do produto. */
function criarCustoUnitario(dados, ctx) {
  const cache = new Map()
  return (it) => {
    if (Number.isFinite(it.custoUnitario)) return it.custoUnitario
    const p = dados.produtos?.[it.produtoId]
    if (!p || !ctx) return null
    if (!cache.has(p.id)) {
      let custo = null
      try {
        const res = precificar(p, ctx)
        custo = Number.isFinite(res.total) && res.total > 0 ? res.total : null
      } catch (e) {
        custo = null
      }
      cache.set(p.id, custo)
    }
    return cache.get(p.id)
  }
}

/**
 * Divide um valor entre as partes, na proporção dos pesos, em centavos exatos: cada parte fica a menos de
 * 1 centavo da conta exata e a soma das partes é o valor (método dos maiores restos).
 */
export function ratearCentavos(valor, pesos) {
  const ws = (pesos || []).map((w) => Math.max(0, n0(w)))
  const alvo = Math.round(n0(valor) * 100)
  const soma = ws.reduce((s, w) => s + w, 0)
  if (!alvo || !(soma > 0)) return ws.map(() => 0)
  const abs = Math.abs(alvo)
  const exatos = ws.map((w) => (abs * w) / soma)
  const partes = exatos.map((e) => Math.floor(e + 1e-7))
  const ordem = exatos.map((e, i) => ({ i, resto: e - partes[i] })).sort((a, b) => b.resto - a.resto || a.i - b.i)
  let falta = abs - partes.reduce((s, x) => s + x, 0)
  for (let k = 0; falta > 0 && k < ordem.length; k++, falta--) partes[ordem[k].i] += 1
  for (let k = ordem.length - 1; falta < 0 && k >= 0; k--) {
    if (partes[ordem[k].i] > 0) {
      partes[ordem[k].i] -= 1
      falta++
    }
  }
  return partes.map((x) => ((alvo < 0 ? -1 : 1) * x) / 100)
}

/**
 * Custo, desconto rateado, imposto e lucro de cada item de um pedido ou venda, tudo em centavos: o que cada
 * linha da planilha mostra soma exatamente o total do pedido ou da venda e o Resumo.
 */
function custearItens(itens, desconto, custoUnitario, imposto) {
  const lista = itens || []
  const subtotal = subtotalItens(lista)
  const totais = ratearCentavos(subtotal, lista.map((it) => n0(it.quantidade) * n0(it.precoUnitario)))
  const descontos = ratearCentavos(desconto, totais)
  const base = round2(Math.max(0, subtotal - n0(desconto)))
  const impostoTotal = round2(base * imposto)
  const impostos = ratearCentavos(impostoTotal, totais.map((t, i) => t - descontos[i]))
  let custo = 0
  let completo = true
  const linhas = lista.map((it, i) => {
    const qtd = n0(it.quantidade)
    const cu = custoUnitario(it)
    const custoItem = cu === null ? null : round2(cu * qtd)
    if (custoItem === null) completo = false
    else custo += custoItem
    const lucro = custoItem === null ? null : round2(totais[i] - descontos[i] - impostos[i] - custoItem)
    return { it, qtd, preco: n0(it.precoUnitario), total: totais[i], desconto: descontos[i], imposto: impostos[i], custoUnit: cu, custo: custoItem, lucro }
  })
  custo = round2(custo)
  return { subtotal, base, imposto: impostoTotal, custo, completo, lucro: completo ? round2(base - impostoTotal - custo) : null, linhas }
}

/** Arredonda para centavos os valores somados do mês ou do período (as contagens já são inteiras). */
const emCentavos = (o) => {
  for (const k of Object.keys(o)) o[k] = round2(o[k])
  return o
}

const vazioMes = () => ({
  pedidos: 0,
  presenciais: 0,
  vendido: 0,
  vendidoPedidos: 0,
  vendidoPresencial: 0,
  devolucoesPresenciais: 0,
  devolvidoPresencial: 0,
  produtos: 0,
  envio: 0,
  descontos: 0,
  recebido: 0,
  devolvido: 0,
  aReceber: 0,
  custo: 0,
  imposto: 0,
  lucro: 0,
  baseLucro: 0,
  semCusto: 0,
})

const ordemMeio = (meio) => {
  const i = MEIOS_PAGAMENTO.indexOf(meio)
  return i < 0 ? MEIOS_PAGAMENTO.length + (meio === SEM_MEIO ? 1 : 0) : i
}

/**
 * Junta tudo o que a tela e a planilha precisam para o período.
 * Vendas contam pela data do pedido ou da venda presencial; o dinheiro (recebimentos, pagamentos na hora,
 * devoluções e estornos), pela data em que entrou ou saiu (regime de caixa).
 */
export function analisarFinanceiro(dados, ctx, intervalo = {}) {
  const { de = null, ate = null } = intervalo
  const dentro = (iso) => (!de && !ate) || (!!iso && (!de || iso >= de) && (!ate || iso <= ate))
  const custoUnitario = criarCustoUnitario(dados, ctx)
  const imposto = n0(ctx?.impostoPct)
  const hoje = hojeISO()
  const todos = Object.values(dados.pedidos || {}).sort((a, b) => n0(a.numero) - n0(b.numero))
  const todasVendas = Object.values(dados.vendas || {}).sort((a, b) => n0(a.numero) - n0(b.numero))
  const meses = new Map()
  const mes = (iso) => {
    const k = String(iso || '').slice(0, 7)
    if (!meses.has(k)) meses.set(k, vazioMes())
    return meses.get(k)
  }

  // ---------- Pedidos (pela data do pedido) ----------
  const pedidos = []
  const itens = []
  for (const p of todos) {
    const data = dataDoPedido(p)
    if (!dentro(data)) continue
    const desconto = n0(p.desconto)
    const envio = n0(p.valorEnvio)
    const c = custearItens(p.itens, desconto, custoUnitario, imposto)
    const subtotal = c.subtotal
    const base = c.base
    if (!p.cancelado) for (const l of c.linhas) itens.push({ ...l, p, ref: p, origem: 'pedido', data })
    const impostoValor = c.imposto
    const lucro = c.lucro
    const linha = {
      p,
      data,
      subtotal,
      envio,
      desconto,
      total: n0(p.total),
      recebido: recebidoPedido(p),
      saldo: saldoPedido(p),
      custo: c.completo ? c.custo : null,
      imposto: impostoValor,
      lucro,
      margem: lucro !== null && base > 0 ? lucro / base : null,
      entregueEm: entregueEm(p),
      atrasado: atrasado(p),
    }
    pedidos.push(linha)
    if (!p.cancelado) {
      const m = mes(data)
      m.pedidos += 1
      m.vendido += linha.total
      m.vendidoPedidos += linha.total
      m.produtos += subtotal
      m.envio += envio
      m.descontos += desconto
      m.aReceber += linha.saldo
      m.imposto += impostoValor
      if (lucro === null) m.semCusto += 1
      else {
        m.custo += c.custo
        m.lucro += lucro
        m.baseLucro += base
      }
    }
  }

  // ---------- Vendas presenciais (jeito contábil) ----------
  // A venda conta na data dela, mesmo que seja devolvida depois (o mês fechado não muda). A devolução entra
  // negativa na data em que o dinheiro voltou ao cliente. Venda lançada por engano não conta em nada.
  const vendas = [] // linhas da aba Vendas presenciais: vendas (+) e devoluções (−)
  const vendasCanceladas = [] // lançadas por engano (só para registro)
  let comNota = 0
  let semNota = 0
  for (const v of todasVendas) {
    const data = dataDaVenda(v)
    const desconto = n0(v.desconto)
    const c = custearItens(v.itens, desconto, custoUnitario, imposto)
    const base = c.base
    const impostoValor = c.imposto
    const lucro = c.lucro
    const linhaDe = (tipo, quando, sinal) => ({
      v,
      tipo,
      data: quando,
      hora: tipo === 'venda' ? horaVenda(v) : '',
      sinal,
      subtotal: sinal * c.subtotal,
      desconto: sinal * desconto,
      total: sinal * n0(v.total),
      qtd: sinal * (v.itens || []).reduce((s2, it) => s2 + n0(it.quantidade), 0),
      custo: c.completo ? sinal * c.custo : null,
      imposto: sinal * impostoValor,
      lucro: lucro === null ? null : sinal * lucro,
      margem: tipo === 'venda' && lucro !== null && base > 0 ? lucro / base : null,
      situacao: situacaoVenda(v),
    })
    const somar = (linha) => {
      vendas.push(linha)
      for (const l of c.linhas) {
        itens.push({
          ...l,
          qtd: linha.sinal * l.qtd,
          total: linha.sinal * l.total,
          desconto: linha.sinal * l.desconto,
          custo: l.custo === null ? null : linha.sinal * l.custo,
          lucro: l.lucro === null ? null : linha.sinal * l.lucro,
          p: null,
          ref: v,
          origem: linha.tipo === 'venda' ? 'presencial' : 'devolucao',
          data: linha.data,
        })
      }
      if (v.notaFiscal?.emitida) comNota += linha.total
      else semNota += linha.total
      const m = mes(linha.data)
      if (linha.tipo === 'venda') {
        m.presenciais += 1
        m.vendidoPresencial += linha.total
      } else {
        m.devolucoesPresenciais += 1
        m.devolvidoPresencial += -linha.total
      }
      m.vendido += linha.total
      m.produtos += linha.subtotal
      m.descontos += linha.desconto
      m.imposto += linha.imposto
      if (lucro === null) {
        if (linha.tipo === 'venda') m.semCusto += 1
      } else {
        m.custo += linha.custo
        m.lucro += linha.lucro
        m.baseLucro += linha.sinal * base
      }
    }
    if (!vendaAconteceu(v)) {
      if (dentro(data)) vendasCanceladas.push(linhaDe('engano', data, 1))
      continue
    }
    if (dentro(data)) somar(linhaDe('venda', data, 1))
    const dev = dataDevolucao(v)
    if (dev && dentro(dev)) somar(linhaDe('devolucao', dev, -1))
  }
  const ordemTipo = (x) => (x.tipo === 'venda' ? 0 : 1)
  vendas.sort((a, b) => String(a.data).localeCompare(String(b.data)) || ordemTipo(a) - ordemTipo(b) || n0(a.v.numero) - n0(b.v.numero))
  const ordemOrigem = (x) => (x.origem === 'pedido' ? 0 : x.origem === 'presencial' ? 1 : 2)
  itens.sort((a, b) => String(a.data).localeCompare(String(b.data)) || ordemOrigem(a) - ordemOrigem(b) || n0(a.ref.numero) - n0(b.ref.numero))

  // ---------- Dinheiro que entrou e saiu (pela data do pagamento) ----------
  const movimentos = []
  for (const p of todos) {
    for (const r of p.recebimentos || []) {
      if (!dentro(r.data)) continue
      movimentos.push({ data: r.data, tipo: 'Recebimento', valor: n0(r.valor), meio: r.meio || '', obs: r.obs || '', p, ref: p, origem: 'pedido' })
      mes(r.data).recebido += n0(r.valor)
    }
    for (const r of p.devolucoes || []) {
      if (!dentro(r.data)) continue
      movimentos.push({ data: r.data, tipo: 'Devolução', valor: -n0(r.valor), meio: r.meio || '', obs: r.motivo || '', p, ref: p, origem: 'pedido' })
      mes(r.data).devolvido += n0(r.valor)
    }
  }
  for (const v of todasVendas) {
    if (!dinheiroEntrou(v)) continue // lançada por engano: o dinheiro nunca entrou
    const data = dataDaVenda(v)
    if (dentro(data)) {
      for (const pg of v.pagamentos || []) {
        if (!(n0(pg.valor) > 0)) continue
        movimentos.push({ data, tipo: 'Venda presencial', valor: n0(pg.valor), meio: pg.meio || '', obs: parcelasDe(pg) > 1 ? `${parcelasDe(pg)}× no crédito` : '', p: null, ref: v, origem: 'venda' })
        mes(data).recebido += n0(pg.valor)
      }
    }
    const dataEstorno = v.cancelamento?.data
    if (dataEstorno && dentro(dataEstorno)) {
      for (const e of estornosDe(v)) {
        movimentos.push({ data: dataEstorno, tipo: 'Estorno de venda presencial', valor: -n0(e.valor), meio: e.meio || '', obs: v.cancelamento.motivo || '', p: null, ref: v, origem: 'venda' })
        mes(dataEstorno).devolvido += n0(e.valor)
      }
    }
  }
  const ordemMov = (x) => (x.origem === 'venda' ? 1 : 0)
  movimentos.sort((a, b) => String(a.data).localeCompare(String(b.data)) || ordemMov(a) - ordemMov(b) || n0(a.ref.numero) - n0(b.ref.numero))

  // Por forma de pagamento e caixa por dia
  const meios = new Map()
  const dias = new Map()
  for (const m of movimentos) {
    const k = m.meio || SEM_MEIO
    if (!meios.has(k)) meios.set(k, { meio: k, entradas: 0, saidas: 0, qtd: 0 })
    const x = meios.get(k)
    if (m.valor >= 0) {
      x.entradas += m.valor
      x.qtd += 1
    } else x.saidas += -m.valor
    if (!dias.has(m.data)) dias.set(m.data, { data: m.data, presencial: 0, pedidos: 0, saidas: 0, porMeio: {} })
    const d = dias.get(m.data)
    if (m.valor < 0) d.saidas += -m.valor
    else if (m.origem === 'venda') d.presencial += m.valor
    else d.pedidos += m.valor
    d.porMeio[k] = (d.porMeio[k] || 0) + m.valor
  }
  const porMeio = [...meios.values()]
    .map((x) => ({ ...x, entradas: round2(x.entradas), saidas: round2(x.saidas), liquido: round2(x.entradas - x.saidas) }))
    .sort((a, b) => ordemMeio(a.meio) - ordemMeio(b.meio))
  const caixa = [...dias.values()]
    .sort((a, b) => String(a.data).localeCompare(String(b.data)))
    .map((d) => ({ ...d, presencial: round2(d.presencial), pedidos: round2(d.pedidos), saidas: round2(d.saidas), porMeio: Object.fromEntries(Object.entries(d.porMeio).map(([k, x]) => [k, round2(x)])), saldo: round2(d.presencial + d.pedidos - d.saidas) }))

  const aReceber = todos
    .filter((p) => !p.cancelado && saldoPedido(p) > 0.004)
    .map((p) => ({
      p,
      data: dataDoPedido(p),
      total: n0(p.total),
      recebido: recebidoPedido(p),
      saldo: saldoPedido(p),
      prazo: p.prazo || null,
      atrasoDias: p.prazo && p.etapa !== 'entregue' ? Math.max(0, diffDias(hoje, p.prazo)) : 0,
    }))
    .sort((a, b) => String(a.prazo || '9999').localeCompare(String(b.prazo || '9999')) || n0(a.p.numero) - n0(b.p.numero))

  const orcamentos = Object.values(dados.orcamentos || {})
    .filter((o) => dentro(o.emitidoEm))
    .sort((a, b) => n0(a.numero) - n0(b.numero))

  const listaMeses = [...meses.entries()].filter(([k]) => k).sort(([a], [b]) => a.localeCompare(b))
  for (const [, m] of listaMeses) emCentavos(m)
  const t = vazioMes()
  for (const [, m] of listaMeses) for (const k of Object.keys(t)) t[k] += m[k]
  emCentavos(t)
  const qtdVendas = t.pedidos + t.presenciais

  const totais = {
    ...t,
    liquido: t.recebido - t.devolvido,
    margem: t.baseLucro > 0 ? t.lucro / t.baseLucro : null,
    ticket: qtdVendas ? (t.vendidoPedidos + t.vendidoPresencial) / qtdVendas : 0,
    cancelados: pedidos.filter((x) => x.p.cancelado).length,
    presenciaisCanceladas: vendasCanceladas.length,
    comNota: round2(comNota),
    semNota: round2(semNota),
    aReceberHoje: round2(aReceber.reduce((s, x) => s + x.saldo, 0)),
    orcEmitidos: orcamentos.length,
    orcAprovados: orcamentos.filter((o) => o.status === 'aprovado').length,
  }

  return { intervalo: { de, ate }, pedidos, vendas, vendasCanceladas, itens, movimentos, porMeio, caixa, aReceber, orcamentos, meses: listaMeses, totais }
}

const NOTA_ESTIMATIVA =
  'Custo e lucro são estimativas: usam o custo do produto guardado na venda (vendas antigas usam o cálculo atual do produto). Lucro = produtos − descontos − imposto − custo; o envio cobrado e as taxas de cartão não entram no lucro.'

const numeroDe = (ref, origem) => (origem === 'pedido' ? numeroDoc(ref?.numero) : codigoVenda(ref))
const itensTexto = (itens) => (itens || []).map((it) => `${it.quantidade}× ${it.nome}`).join('; ')
const vazioSeZero = (v) => (Math.abs(n0(v)) < 0.005 ? null : v)

/** Planilha financeira completa do período. */
export async function xlsxFinanceiro(dados, ctx, intervalo) {
  const f = analisarFinanceiro(dados, ctx, intervalo)
  const t = f.totais
  const cfg = dados.config || {}
  const negocio = cfg.negocio?.nome?.trim() || 'Bancada 3D'
  const clientes = dados.clientes || {}
  const whats = (p) => clientes[p.clienteId]?.whatsapp || ''
  const livro = await novoLivro(`Financeiro — ${negocio}`)
  const M = (v) => ({ v, tipo: 'moeda' })
  const I = (v) => ({ v, tipo: 'inteiro' })

  const meiosResumo = f.porMeio.filter((x) => x.entradas > 0.004 || x.saidas > 0.004)
  livro.aba('Resumo', {
    antes: [
      [`Relatório financeiro — ${negocio}`],
      ['Período', rotuloIntervalo(f.intervalo)],
      ['Gerado em', { v: Date.now(), tipo: 'datahora' }],
      [],
      ['Indicador', 'Valor'],
      ['Pedidos no período', I(t.pedidos)],
      ['Vendas presenciais no período', I(t.presenciais)],
      ['Vendido (pedidos + vendas presenciais, já sem devoluções)', M(t.vendido)],
      ['Vendido em pedidos', M(t.vendidoPedidos)],
      ['Vendido em vendas presenciais', M(t.vendidoPresencial)],
      ['Devoluções de vendas presenciais', M(-t.devolvidoPresencial)],
      ['Produtos', M(t.produtos)],
      ['Envio cobrado', M(t.envio)],
      ['Descontos', M(t.descontos)],
      ['Recebido', M(t.recebido)],
      ['Devolvido e estornado', M(t.devolvido)],
      ['Recebido líquido', M(t.liquido)],
      ['A receber dos pedidos do período', M(t.aReceber)],
      ['A receber hoje (todos os pedidos em aberto)', M(t.aReceberHoje)],
      ['Custo estimado dos produtos', M(t.custo)],
      ['Imposto estimado', M(t.imposto)],
      ['Lucro estimado', M(t.lucro)],
      ['Margem estimada', t.margem === null ? '—' : { v: t.margem, tipo: 'pct' }],
      ['Ticket médio', M(t.ticket)],
      ['Pedidos cancelados', I(t.cancelados)],
      ['Vendas presenciais devolvidas', I(t.devolucoesPresenciais)],
      ['Vendas presenciais lançadas por engano', I(t.presenciaisCanceladas)],
      ['Orçamentos emitidos', I(t.orcEmitidos)],
      ['Orçamentos aprovados', I(t.orcAprovados)],
      [],
      ['Recebido por forma de pagamento', 'Entradas', 'Devoluções', 'Líquido'],
      ...(meiosResumo.length ? meiosResumo.map((x) => [x.meio, M(x.entradas), M(-x.saidas), M(x.liquido)]) : [['Nenhuma entrada no período']]),
      [],
      ['Vendas presenciais e nota fiscal (já sem devoluções)', 'Valor'],
      ['Com nota fiscal emitida', M(t.comNota)],
      ['Sem nota fiscal', M(t.semNota)],
      [],
      ['Por mês'],
    ],
    colunas: [
      { titulo: 'Mês', tipo: 'mes' },
      { titulo: 'Pedidos', tipo: 'inteiro' },
      { titulo: 'Vendas presenciais', tipo: 'inteiro' },
      { titulo: 'Vendido', tipo: 'moeda' },
      { titulo: 'Vendido em pedidos', tipo: 'moeda' },
      { titulo: 'Vendido presencial', tipo: 'moeda' },
      { titulo: 'Devoluções presenciais', tipo: 'moeda' },
      { titulo: 'Produtos', tipo: 'moeda' },
      { titulo: 'Envio', tipo: 'moeda' },
      { titulo: 'Descontos', tipo: 'moeda' },
      { titulo: 'Recebido', tipo: 'moeda' },
      { titulo: 'Devolvido', tipo: 'moeda' },
      { titulo: 'Recebido líquido', tipo: 'moeda' },
      { titulo: 'A receber', tipo: 'moeda' },
      { titulo: 'Custo estimado', tipo: 'moeda' },
      { titulo: 'Imposto estimado', tipo: 'moeda' },
      { titulo: 'Lucro estimado', tipo: 'moeda' },
      { titulo: 'Margem', tipo: 'pct' },
      { titulo: 'Ticket médio', tipo: 'moeda' },
    ],
    linhas: f.meses.map(([k, m]) => {
      const qtd = m.pedidos + m.presenciais
      return [
        `${k}-01`,
        m.pedidos,
        m.presenciais,
        m.vendido,
        m.vendidoPedidos,
        m.vendidoPresencial,
        -m.devolvidoPresencial,
        m.produtos,
        m.envio,
        m.descontos,
        m.recebido,
        m.devolvido,
        m.recebido - m.devolvido,
        m.aReceber,
        m.custo,
        m.imposto,
        m.lucro,
        m.baseLucro > 0 ? m.lucro / m.baseLucro : null,
        qtd ? (m.vendidoPedidos + m.vendidoPresencial) / qtd : null,
      ]
    }),
    total: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16],
    filtro: false,
    depois: [[NOTA_ESTIMATIVA]],
  })

  livro.aba('Movimentações', {
    antes: [[`Entradas e devoluções pela data do pagamento (pedidos e vendas presenciais) — ${rotuloIntervalo(f.intervalo)}`], []],
    colunas: [
      { titulo: 'Data', tipo: 'data' },
      { titulo: 'Tipo' },
      { titulo: 'Pedido ou venda' },
      { titulo: 'Cliente' },
      { titulo: 'Meio de pagamento' },
      { titulo: 'Valor', tipo: 'moeda' },
      { titulo: 'Observação' },
    ],
    linhas: f.movimentos.map((m) => [m.data, m.tipo, numeroDe(m.ref, m.origem), m.origem === 'venda' ? nomeCliente(m.ref) : m.ref.clienteNome || '', m.meio, m.valor, m.obs]),
    total: [5],
  })

  const meiosCaixa = f.porMeio.map((x) => x.meio)
  livro.aba('Caixa por dia', {
    antes: [[`Dinheiro que entrou e saiu em cada dia (regime de caixa), já sem as devoluções — ${rotuloIntervalo(f.intervalo)}`], []],
    colunas: [
      { titulo: 'Data', tipo: 'data' },
      { titulo: 'Vendas presenciais', tipo: 'moeda' },
      { titulo: 'Recebido de pedidos', tipo: 'moeda' },
      { titulo: 'Devoluções e estornos', tipo: 'moeda' },
      { titulo: 'Saldo do dia', tipo: 'moeda' },
      ...meiosCaixa.map((k) => ({ titulo: k, tipo: 'moeda' })),
    ],
    linhas: f.caixa.map((d) => [d.data, vazioSeZero(d.presencial), vazioSeZero(d.pedidos), vazioSeZero(-d.saidas), d.saldo, ...meiosCaixa.map((k) => vazioSeZero(d.porMeio[k] || 0))]),
    total: [1, 2, 3, 4, ...meiosCaixa.map((_, i) => 5 + i)],
    soltasAlargam: false,
    depois: [['Cada coluna de forma de pagamento mostra o líquido do dia (entradas − devoluções). A linha Total é o resumo do período por forma de pagamento, para conferir com o banco e a maquininha.']],
  })

  livro.aba('Pedidos', {
    colunas: [
      { titulo: 'Pedido' },
      { titulo: 'Data', tipo: 'data' },
      { titulo: 'Cliente' },
      { titulo: 'WhatsApp' },
      { titulo: 'Situação' },
      { titulo: 'Prazo', tipo: 'data' },
      { titulo: 'Entregue em', tipo: 'data' },
      { titulo: 'Itens', largura: 40 },
      { titulo: 'Qtd. de itens', tipo: 'inteiro' },
      { titulo: 'Produtos', tipo: 'moeda' },
      { titulo: 'Envio', tipo: 'moeda' },
      { titulo: 'Desconto', tipo: 'moeda' },
      { titulo: 'Total', tipo: 'moeda' },
      { titulo: 'Recebido', tipo: 'moeda' },
      { titulo: 'A receber', tipo: 'moeda' },
      { titulo: 'Custo estimado', tipo: 'moeda' },
      { titulo: 'Imposto estimado', tipo: 'moeda' },
      { titulo: 'Lucro estimado', tipo: 'moeda' },
      { titulo: 'Margem', tipo: 'pct' },
      { titulo: 'Origem' },
      { titulo: 'Observações', largura: 30 },
    ],
    linhas: f.pedidos
      .filter((x) => !x.p.cancelado)
      .map((x) => {
        const p = x.p
        const orc = p.orcamentoId ? dados.orcamentos?.[p.orcamentoId] : null
        return [
          numeroDoc(p.numero),
          x.data,
          p.clienteNome || '',
          whats(p),
          rotuloEtapa(etapaVisivel(p)) + (x.atrasado ? ' (atrasado)' : ''),
          p.prazo || null,
          x.entregueEm,
          itensTexto(p.itens),
          (p.itens || []).reduce((s, it) => s + n0(it.quantidade), 0),
          x.subtotal,
          x.envio,
          x.desconto,
          x.total,
          x.recebido,
          x.saldo,
          x.custo,
          x.imposto,
          x.lucro,
          x.margem,
          orc ? `Orçamento ${numeroDoc(orc.numero)}` : p.origem === 'orcamento' ? 'Orçamento' : 'Catálogo',
          p.observacoes || '',
        ]
      }),
    total: [8, 9, 10, 11, 12, 13, 14, 15, 16, 17],
  })

  // Uma coluna por forma de pagamento (soma fácil para a contabilidade); devoluções entram negativas.
  const formas = (x) => (x.tipo === 'venda' ? (x.v.pagamentos || []).map((pg) => ({ meio: pg.meio, valor: n0(pg.valor) })) : estornosDe(x.v).map((e) => ({ meio: e.meio, valor: -n0(e.valor) })))
  const usados = new Set()
  for (const x of f.vendas) for (const pg of formas(x)) if (Math.abs(pg.valor) > 0.004) usados.add(pg.meio || SEM_MEIO)
  const meiosVendas = [...usados].sort((a, b) => ordemMeio(a) - ordemMeio(b))
  const k = meiosVendas.length
  livro.aba('Vendas presenciais', {
    antes: [[`Vendas no balcão, loja ou feira, pagas na hora, pela data da venda; devoluções entram negativas na data em que o dinheiro voltou ao cliente — ${rotuloIntervalo(f.intervalo)}. Vendas lançadas por engano ficam na aba Cancelados.`], []],
    colunas: [
      { titulo: 'Nº' },
      { titulo: 'Tipo' },
      { titulo: 'Data', tipo: 'data' },
      { titulo: 'Hora' },
      { titulo: 'Cliente' },
      { titulo: 'Local' },
      { titulo: 'Itens', largura: 40 },
      { titulo: 'Qtd. de itens', tipo: 'inteiro' },
      { titulo: 'Produtos', tipo: 'moeda' },
      { titulo: 'Desconto', tipo: 'moeda' },
      { titulo: 'Total', tipo: 'moeda' },
      { titulo: 'Forma de pagamento', largura: 30 },
      ...meiosVendas.map((m) => ({ titulo: m, tipo: 'moeda' })),
      { titulo: 'Nota fiscal' },
      { titulo: 'Nº da nota' },
      { titulo: 'Custo estimado', tipo: 'moeda' },
      { titulo: 'Imposto estimado', tipo: 'moeda' },
      { titulo: 'Lucro estimado', tipo: 'moeda' },
      { titulo: 'Margem', tipo: 'pct' },
      { titulo: 'Situação', largura: 26 },
      { titulo: 'Observações', largura: 30 },
    ],
    linhas: f.vendas.map((x) => {
      const v = x.v
      const venda = x.tipo === 'venda'
      const porMeio = {}
      for (const pg of formas(x)) {
        const m = pg.meio || SEM_MEIO
        porMeio[m] = (porMeio[m] || 0) + pg.valor
      }
      const dev = dataDevolucao(v)
      return [
        codigoVenda(v),
        venda ? 'Venda' : 'Devolução',
        x.data,
        x.hora,
        nomeCliente(v),
        v.local || '',
        itensTexto(v.itens),
        x.qtd,
        x.subtotal,
        x.desconto,
        x.total,
        venda ? resumoPagamentos(v.pagamentos) : `Devolvido: ${resumoPagamentos(estornosDe(v))}`,
        ...meiosVendas.map((m) => vazioSeZero(porMeio[m] || 0)),
        v.notaFiscal?.emitida ? 'Emitida' : 'Sem nota',
        v.notaFiscal?.emitida ? v.notaFiscal.numero || '' : '',
        x.custo,
        x.imposto,
        x.lucro,
        x.margem,
        venda ? (dev ? `Devolvida em ${fmtData(dev)}` : 'Paga') : `Devolução da venda de ${fmtData(v.data)}`,
        venda ? v.observacoes || '' : v.cancelamento?.motivo || '',
      ]
    }),
    total: [7, 8, 9, 10, ...meiosVendas.map((_, i) => 12 + i), 14 + k, 15 + k, 16 + k],
    soltasAlargam: false,
  })

  const cancelados = [
    ...f.pedidos
      .filter((x) => x.p.cancelado)
      .map((x) => {
        const h = [...(x.p.historico || [])].reverse().find((r) => r.tipo === 'cancelado')
        return [numeroDoc(x.p.numero), x.data, x.p.clienteNome || '', itensTexto(x.p.itens), x.total, x.recebido, h?.motivo || '', 'Pedido']
      }),
    ...f.vendasCanceladas.map((x) => [
      codigoVenda(x.v),
      x.data,
      nomeCliente(x.v),
      itensTexto(x.v.itens),
      x.total,
      0,
      x.v.cancelamento?.motivo || '',
      'Venda presencial · lançada por engano',
    ]),
  ]
  livro.aba('Cancelados', {
    antes: [['Pedidos cancelados e vendas presenciais lançadas por engano no período (não entram nas vendas nem no caixa). O dinheiro devolvido de pedidos aparece em Movimentações; as devoluções de vendas presenciais ficam, negativas, na aba Vendas presenciais.'], []],
    colunas: [
      { titulo: 'Nº' },
      { titulo: 'Data', tipo: 'data' },
      { titulo: 'Cliente' },
      { titulo: 'Itens', largura: 40 },
      { titulo: 'Total', tipo: 'moeda' },
      { titulo: 'Recebido líquido', tipo: 'moeda' },
      { titulo: 'Motivo', largura: 34 },
      { titulo: 'Tipo' },
    ],
    linhas: cancelados,
    total: [4, 5],
  })

  livro.aba('Itens vendidos', {
    colunas: [
      { titulo: 'Pedido ou venda' },
      { titulo: 'Data', tipo: 'data' },
      { titulo: 'Cliente' },
      { titulo: 'Produto', largura: 32 },
      { titulo: 'SKU' },
      { titulo: 'Quantidade', tipo: 'decimal' },
      { titulo: 'Preço unitário', tipo: 'moeda' },
      { titulo: 'Total do item', tipo: 'moeda' },
      { titulo: 'Desconto rateado', tipo: 'moeda' },
      { titulo: 'Custo unitário', tipo: 'moeda' },
      { titulo: 'Custo total', tipo: 'moeda' },
      { titulo: 'Lucro estimado', tipo: 'moeda' },
      { titulo: 'Canal' },
    ],
    linhas: f.itens.map((x) => [
      numeroDe(x.ref, x.origem),
      x.data,
      x.origem === 'pedido' ? x.ref.clienteNome || '' : nomeCliente(x.ref),
      x.it.nome || '',
      x.it.sku || '',
      x.qtd,
      x.preco,
      x.total,
      x.desconto,
      x.custoUnit,
      x.custo,
      x.lucro,
      x.origem === 'pedido' ? 'Pedido' : x.origem === 'presencial' ? 'Venda presencial' : 'Devolução presencial',
    ]),
    total: [5, 7, 8, 10, 11],
  })

  livro.aba('A receber', {
    antes: [[`Pedidos com valor em aberto hoje (${fmtData(hojeISO())}), de qualquer data. Vendas presenciais já entram pagas.`], []],
    colunas: [
      { titulo: 'Pedido' },
      { titulo: 'Data', tipo: 'data' },
      { titulo: 'Cliente' },
      { titulo: 'WhatsApp' },
      { titulo: 'Total', tipo: 'moeda' },
      { titulo: 'Recebido', tipo: 'moeda' },
      { titulo: 'A receber', tipo: 'moeda' },
      { titulo: 'Prazo', tipo: 'data' },
      { titulo: 'Situação' },
      { titulo: 'Dias de atraso', tipo: 'inteiro' },
    ],
    linhas: f.aReceber.map((x) => [numeroDoc(x.p.numero), x.data, x.p.clienteNome || '', whats(x.p), x.total, x.recebido, x.saldo, x.prazo, rotuloEtapa(x.p.etapa), x.atrasoDias || null]),
    total: [4, 5, 6],
  })

  livro.aba('Orçamentos', {
    colunas: [
      { titulo: 'Orçamento' },
      { titulo: 'Emitido', tipo: 'data' },
      { titulo: 'Válido até', tipo: 'data' },
      { titulo: 'Cliente' },
      { titulo: 'Situação' },
      { titulo: 'Itens', largura: 40 },
      { titulo: 'Total', tipo: 'moeda' },
      { titulo: 'Pedido gerado' },
    ],
    linhas: f.orcamentos.map((o) => {
      const ped = o.pedidoId ? dados.pedidos?.[o.pedidoId] : null
      return [numeroDoc(o.numero), o.emitidoEm || null, validadeOrcamento(o), o.clienteNome || '', statusOrcamento(o).rotulo, itensTexto(o.itens), totalOrcamento(o), ped ? numeroDoc(ped.numero) : '']
    }),
    total: [6],
  })

  const fixos = cfg.custosFixos || []
  const somaFixos = fixos.reduce((s, x) => s + n0(x.valorMensal), 0)
  const producao = n0(cfg.producaoMensalUnidades)
  livro.aba('Custos fixos', {
    colunas: [{ titulo: 'Custo fixo', largura: 34 }, { titulo: 'Valor mensal', tipo: 'moeda' }],
    linhas: fixos.map((x) => [x.nome || 'Sem nome', n0(x.valorMensal)]),
    total: [1],
    filtro: false,
    depois: [
      ['Produção mensal (unidades)', producao ? { v: producao, tipo: 'inteiro' } : 'não informada'],
      ['Rateio por unidade', producao ? M(somaFixos / producao) : '—'],
    ],
  })

  return livro.blob()
}

export function nomeArquivoFinanceiro({ de, ate }) {
  return de || ate ? `financeiro-${de || 'inicio'}-a-${ate || hojeISO()}.xlsx` : `financeiro-completo-${hojeISO()}.xlsx`
}
