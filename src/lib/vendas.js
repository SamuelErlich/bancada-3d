// Venda presencial (balcão, loja ou feira): o cliente paga na hora, a venda não vira pedido e entra
// direto no financeiro — as vendas contam pela data da venda; o dinheiro, pela data em que entrou ou saiu.
// Depois de registrada, itens, valores e pagamento não mudam: para corrigir, cancela e registra de novo.
import { fmtBRL, fmtData, hojeISO, isoDe, n0, novoId, numeroDoc, round2 } from './format.js'

/** Formas de pagamento na hora (os nomes são os mesmos dos recebimentos dos pedidos). */
export const MEIOS_PRESENCIAL = [
  { valor: 'Dinheiro', curto: 'Dinheiro', icone: 'dinheiro' },
  { valor: 'Pix', curto: 'Pix', icone: 'pix' },
  { valor: 'Cartão de débito', curto: 'Débito', icone: 'cartao' },
  { valor: 'Cartão de crédito', curto: 'Crédito', icone: 'cartao' },
  { valor: 'Outro', curto: 'Outro', icone: 'mais' },
]

export const MAX_PARCELAS = 12
export const CONSUMIDOR_FINAL = 'Consumidor final'
const TOL = 0.005

export function codigoVenda(v) {
  return `V-${numeroDoc(v?.numero)}`
}

export function rotuloVenda(v) {
  return `Venda ${codigoVenda(v)}`
}

export function nomeCliente(v) {
  return String(v?.clienteNome || '').trim() || CONSUMIDOR_FINAL
}

export function curtoMeio(meio) {
  return MEIOS_PRESENCIAL.find((m) => m.valor === meio)?.curto || meio || 'Não informado'
}

export function parcelasDe(p) {
  return p?.meio === 'Cartão de crédito' ? Math.max(1, Math.floor(n0(p.parcelas)) || 1) : 1
}

export function rotuloPagamento(p) {
  const parc = parcelasDe(p)
  return parc > 1 ? `${p.meio} em ${parc}×` : p?.meio || 'Não informado'
}

/** "Pix" quando é uma forma só; "Dinheiro R$ 50,00 + Pix R$ 30,00" quando foi dividido. */
export function resumoPagamentos(pagamentos, { curto = false } = {}) {
  const lista = (pagamentos || []).filter((p) => n0(p.valor) > 0)
  const nome = (p) => (curto ? curtoMeio(p.meio) + (parcelasDe(p) > 1 ? ` ${parcelasDe(p)}×` : '') : rotuloPagamento(p))
  if (!lista.length) return '—'
  if (lista.length === 1) return nome(lista[0])
  return lista.map((p) => `${nome(p)} ${fmtBRL(n0(p.valor))}`).join(' + ')
}

export function subtotalVenda(itens) {
  return round2((itens || []).reduce((s, it) => s + n0(it.quantidade) * n0(it.precoUnitario), 0))
}

/** Desconto em reais a partir de { tipo: 'valor' | 'pct', valor }. */
export function descontoEmReais(subtotal, desconto) {
  if (!desconto || !Number.isFinite(desconto.valor)) return 0
  if (desconto.tipo === 'pct') return round2((n0(subtotal) * Math.min(100, Math.max(0, desconto.valor))) / 100)
  return round2(Math.max(0, desconto.valor))
}

export function somaPagamentos(pagamentos) {
  return round2((pagamentos || []).reduce((s, p) => s + n0(p.valor), 0))
}

export function trocoDe(pagamentos) {
  return round2(
    (pagamentos || []).reduce((s, p) => (p.meio === 'Dinheiro' && Number.isFinite(p.recebido) && p.recebido > n0(p.valor) ? s + (p.recebido - n0(p.valor)) : s), 0),
  )
}

/** Atalhos para o "recebi em dinheiro": notas e valores redondos acima do valor. */
export function sugestoesTroco(valor) {
  const v = round2(n0(valor))
  if (!(v > 0)) return []
  const candidatos = [10, 20, 50, 100].map((passo) => Math.ceil((v - TOL) / passo) * passo).concat(200)
  return [...new Set(candidatos.filter((c) => c > v + TOL))].sort((a, b) => a - b).slice(0, 3)
}

export function novoPagamento(meio = 'Pix', valor = null) {
  return { id: novoId(), meio, valor, recebido: null, parcelas: 1 }
}

/** Valor digitado em reais levado para centavos (vazio e inválido continuam como estão, para a validação avisar). */
export function centavos(v) {
  return Number.isFinite(v) ? round2(v) : v
}

const quebraCentavo = (x) => Number.isFinite(x) && Math.abs(round2(x) - x) > 1e-9

/** Primeira mensagem de erro da venda montada para registrar, ou null. */
export function validarVenda(v, hoje = hojeISO()) {
  const itens = v.itens || []
  if (!itens.length) return 'Adicione pelo menos um produto.'
  if (itens.length > 200) return 'O limite é de 200 itens por venda.'
  if (itens.some((it) => !String(it.nome || '').trim())) return 'Dê um nome a cada item.'
  if (itens.some((it) => !(Number.isInteger(it.quantidade) && it.quantidade >= 1 && it.quantidade <= 100000))) return 'A quantidade de cada item deve ficar entre 1 e 100.000.'
  if (itens.some((it) => !(Number.isFinite(it.precoUnitario) && it.precoUnitario >= 0))) return 'Revise o preço dos itens.'
  // Dinheiro só em centavos: o que é conferido aqui é exatamente o que fica gravado e vai para o relatório.
  if (itens.some((it) => quebraCentavo(it.precoUnitario))) return 'Use no máximo 2 casas depois da vírgula nos preços.'
  const subtotal = subtotalVenda(itens)
  if (!(Number.isFinite(v.desconto) && v.desconto >= 0)) return 'Revise o desconto.'
  if (quebraCentavo(v.desconto)) return 'Use no máximo 2 casas depois da vírgula no desconto.'
  if (v.desconto > subtotal + TOL) return 'O desconto passa do valor dos itens.'
  const total = round2(subtotal - v.desconto)
  if (!(total > 0)) return 'O total da venda precisa ser maior que zero.'
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(v.data || ''))) return 'Informe a data da venda.'
  if (v.data > hoje) return 'A data da venda não pode ser no futuro.'
  const pags = v.pagamentos || []
  if (!pags.length) return 'Escolha a forma de pagamento.'
  if (pags.length > 6) return 'Divida o pagamento em até 6 formas.'
  if (pags.some((p) => !p.meio)) return 'Escolha a forma de cada pagamento.'
  if (pags.some((p) => !(Number.isFinite(p.valor) && p.valor > 0))) return 'Revise os valores do pagamento.'
  if (pags.some((p) => quebraCentavo(p.valor) || quebraCentavo(p.recebido))) return 'Use no máximo 2 casas depois da vírgula no pagamento.'
  const pago = somaPagamentos(pags)
  if (Math.abs(pago - total) > TOL) return pago < total ? `Falta ${fmtBRL(total - pago)} no pagamento.` : `O pagamento passa ${fmtBRL(pago - total)} do total.`
  for (const p of pags) {
    if (p.meio === 'Dinheiro' && p.recebido !== null && p.recebido !== undefined) {
      if (!Number.isFinite(p.recebido)) return 'Revise o valor recebido em dinheiro.'
      if (p.recebido < n0(p.valor) - TOL) return 'O valor recebido em dinheiro é menor que o valor pago em dinheiro.'
    }
    if (p.meio === 'Cartão de crédito' && p.parcelas !== null && p.parcelas !== undefined && !(Number.isInteger(p.parcelas) && p.parcelas >= 1 && p.parcelas <= MAX_PARCELAS)) {
      return `As parcelas no crédito vão de 1 a ${MAX_PARCELAS}.`
    }
  }
  return validarDetalhesVenda(v)
}

/** Só o que pode mudar depois de registrada (cliente, local, nota e observações). */
export function validarDetalhesVenda(v) {
  if (String(v.clienteNome || '').trim().length > 120) return 'O nome do cliente pode ter até 120 caracteres.'
  if (String(v.local || '').trim().length > 60) return 'O local pode ter até 60 caracteres.'
  if (String(v.notaFiscal?.numero || '').trim().length > 30) return 'O número da nota pode ter até 30 caracteres.'
  if (String(v.observacoes || '').length > 500) return 'As observações podem ter até 500 caracteres.'
  return null
}

// ---------- Situação e dinheiro ----------

export function situacaoVenda(v) {
  if (!v?.cancelada) return { valor: 'paga', rotulo: 'Paga', tipo: 'ok' }
  if (v.cancelamento?.tipo === 'engano') return { valor: 'engano', rotulo: 'Cancelada · lançada por engano', tipo: '' }
  return { valor: 'devolvida', rotulo: 'Devolvida', tipo: 'bad' }
}

/** Conta como venda (entra no vendido, no lucro e no histórico do cliente). */
export function vendaValida(v) {
  return !!v && !v.cancelada
}

/** O dinheiro entrou no caixa? Só não entrou quando a venda foi lançada por engano. */
export function dinheiroEntrou(v) {
  return !!v && !(v.cancelada && v.cancelamento?.tipo === 'engano')
}

/** Devoluções feitas ao cliente quando a venda foi cancelada com devolução. */
export function estornosDe(v) {
  if (!v?.cancelada || v.cancelamento?.tipo !== 'devolucao') return []
  return (v.cancelamento.estornos || []).filter((e) => n0(e.valor) > 0)
}

/** Devolver pelo mesmo meio de cada pagamento. */
export function estornoPadrao(v) {
  return (v.pagamentos || []).filter((p) => n0(p.valor) > 0).map((p) => ({ meio: p.meio, valor: round2(n0(p.valor)) }))
}

export function horaVenda(v) {
  if (!Number.isFinite(v?.criadoEm)) return ''
  const d = new Date(v.criadoEm)
  if (isoDe(d) !== v.data) return '' // registrada depois, em outro dia: a hora não é a da venda
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

export function dataHoraVenda(v) {
  const h = horaVenda(v)
  return `${fmtData(v.data)}${h ? ` às ${h}` : ''}`
}

/** A venda aconteceu (o dinheiro entrou)? Conta no dia da venda, mesmo que tenha sido devolvida depois. */
export const vendaAconteceu = dinheiroEntrou

/** Data em que o dinheiro voltou ao cliente (venda cancelada com devolução), ou null. */
export function dataDevolucao(v) {
  return v?.cancelada && v.cancelamento?.tipo === 'devolucao' ? v.cancelamento.data || null : null
}

/**
 * Vendas de um período no jeito contábil: a venda conta na data dela (mesmo se devolvida depois) e a
 * devolução entra negativa na data em que o dinheiro voltou. Lançada por engano não conta.
 */
export function resumoPeriodo(vendas, { de = null, ate = null } = {}) {
  const dentro = (iso) => !!iso && (!de || iso >= de) && (!ate || iso <= ate)
  const r = { vendas: 0, bruto: 0, devolucoes: 0, devolvido: 0, liquido: 0 }
  for (const v of vendas || []) {
    if (!vendaAconteceu(v)) continue
    if (dentro(v.data)) {
      r.vendas += 1
      r.bruto = round2(r.bruto + n0(v.total))
    }
    if (dentro(dataDevolucao(v))) {
      r.devolucoes += 1
      r.devolvido = round2(r.devolvido + n0(v.total))
    }
  }
  r.liquido = round2(r.bruto - r.devolvido)
  return r
}

/** Vendido no dia (já sem as devoluções do dia) e o caixa do dia por forma de pagamento. */
export function resumoDoDia(vendas, iso) {
  const p = resumoPeriodo(vendas, { de: iso, ate: iso })
  const r = { vendas: p.vendas, vendido: p.liquido, bruto: p.bruto, porMeio: {}, estornado: 0 }
  const soma = (meio, valor) => {
    const k = meio || 'Não informado'
    r.porMeio[k] = round2((r.porMeio[k] || 0) + valor)
  }
  for (const v of vendas || []) {
    if (v.data === iso && dinheiroEntrou(v)) for (const pg of v.pagamentos || []) soma(pg.meio, n0(pg.valor))
    if (dataDevolucao(v) === iso) {
      for (const e of estornosDe(v)) {
        soma(e.meio, -n0(e.valor))
        r.estornado = round2(r.estornado + n0(e.valor))
      }
    }
  }
  return r
}

function primeiroNome(nome) {
  return String(nome || '').trim().split(/\s+/)[0] || ''
}

/** Comprovante em texto para o WhatsApp. */
export function mensagemVenda(v, cfg) {
  const nome = primeiroNome(v.clienteNome)
  const linhas = [nome ? `Olá, ${nome}! Obrigado pela compra.` : 'Olá! Obrigado pela compra.', `${rotuloVenda(v)} · ${dataHoraVenda(v)}`]
  for (const it of v.itens || []) linhas.push(`• ${it.quantidade}× ${it.nome}: ${fmtBRL(n0(it.quantidade) * n0(it.precoUnitario))}`)
  if (n0(v.desconto) > 0) linhas.push(`Desconto: ${fmtBRL(n0(v.desconto))}`)
  linhas.push(`Total: ${fmtBRL(n0(v.total))}`)
  linhas.push(`Pagamento: ${resumoPagamentos(v.pagamentos)}`)
  if (n0(v.troco) > 0) linhas.push(`Troco: ${fmtBRL(n0(v.troco))}`)
  if (v.notaFiscal?.emitida && String(v.notaFiscal.numero || '').trim()) linhas.push(`Nota fiscal nº ${String(v.notaFiscal.numero).trim()}`)
  const negocio = cfg?.negocio?.nome?.trim()
  return linhas.join('\n') + (negocio ? `\n\n${negocio}` : '')
}

export function resumoItensVenda(itens, max = 2) {
  const lista = (itens || []).map((it) => `${it.quantidade}× ${it.nome}`)
  if (lista.length <= max) return lista.join(', ')
  return lista.slice(0, max).join(', ') + ` e mais ${lista.length - max}`
}
