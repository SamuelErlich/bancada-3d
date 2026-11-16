// Testes da venda presencial e de como ela entra no financeiro (rode com: npm test)
import assert from 'node:assert/strict'
import {
  centavos,
  codigoVenda,
  descontoEmReais,
  dinheiroEntrou,
  estornoPadrao,
  mensagemVenda,
  resumoDoDia,
  resumoPagamentos,
  situacaoVenda,
  somaPagamentos,
  sugestoesTroco,
  trocoDe,
  validarDetalhesVenda,
  validarVenda,
  vendaValida,
} from '../src/lib/vendas.js'
import { analisarFinanceiro, ratearCentavos } from '../src/lib/financeiro.js'
import { dadosExemplo } from '../src/lib/defaults.js'
import { addDias, fmtBRL, hojeISO, round2 } from '../src/lib/format.js'

const perto = (a, b, msg) => assert.ok(Math.abs(a - b) < 1e-6, `${msg}: ${a} ≠ ${b}`)

// ---------- Contas da venda ----------
assert.equal(codigoVenda({ numero: 7 }), 'V-0007')
assert.equal(descontoEmReais(200, { tipo: 'pct', valor: 10 }), 20)
assert.equal(descontoEmReais(200, { tipo: 'valor', valor: 15.5 }), 15.5)
assert.equal(descontoEmReais(200, { tipo: 'pct', valor: null }), 0)
assert.equal(trocoDe([{ meio: 'Dinheiro', valor: 37.5, recebido: 50 }, { meio: 'Pix', valor: 10 }]), 12.5)
assert.equal(trocoDe([{ meio: 'Dinheiro', valor: 37.5, recebido: null }]), 0)
assert.deepEqual(sugestoesTroco(37.5), [40, 50, 100])
assert.deepEqual(sugestoesTroco(8), [10, 20, 50])
assert.deepEqual(sugestoesTroco(40), [50, 100, 200])
assert.deepEqual(sugestoesTroco(0), [])
assert.equal(resumoPagamentos([{ meio: 'Pix', valor: 30 }]), 'Pix')
assert.equal(resumoPagamentos([{ meio: 'Cartão de crédito', valor: 100, parcelas: 3 }]), 'Cartão de crédito em 3×')
assert.equal(resumoPagamentos([{ meio: 'Dinheiro', valor: 50 }, { meio: 'Pix', valor: 30 }]), `Dinheiro ${fmtBRL(50)} + Pix ${fmtBRL(30)}`)
assert.equal(resumoPagamentos([{ meio: 'Cartão de débito', valor: 10 }], { curto: true }), 'Débito')

// ---------- Validação ----------
const hoje = hojeISO()
const base = {
  itens: [{ nome: 'Vaso', quantidade: 2, precoUnitario: 50 }],
  desconto: 10,
  data: hoje,
  pagamentos: [{ meio: 'Pix', valor: 90 }],
}
assert.equal(validarVenda(base), null)
assert.equal(validarVenda({ ...base, itens: [] }), 'Adicione pelo menos um produto.')
assert.equal(validarVenda({ ...base, desconto: 150 }), 'O desconto passa do valor dos itens.')
assert.equal(validarVenda({ ...base, desconto: 100, pagamentos: [] }), 'O total da venda precisa ser maior que zero.')
assert.equal(validarVenda({ ...base, data: addDias(hoje, 1) }), 'A data da venda não pode ser no futuro.')
assert.match(validarVenda({ ...base, pagamentos: [{ meio: 'Pix', valor: 80 }] }), /^Falta R\$/)
assert.match(validarVenda({ ...base, pagamentos: [{ meio: 'Pix', valor: 60 }, { meio: 'Dinheiro', valor: 40 }] }), /^O pagamento passa/)
assert.equal(validarVenda({ ...base, pagamentos: [{ meio: 'Dinheiro', valor: 90, recebido: 50 }] }), 'O valor recebido em dinheiro é menor que o valor pago em dinheiro.')
assert.equal(validarVenda({ ...base, pagamentos: [{ meio: 'Dinheiro', valor: 90, recebido: 100 }] }), null)
assert.equal(validarVenda({ ...base, pagamentos: [{ meio: 'Cartão de crédito', valor: 90, parcelas: 13 }] }), 'As parcelas no crédito vão de 1 a 12.')
assert.equal(validarVenda({ ...base, itens: [{ nome: 'Vaso', quantidade: 1.5, precoUnitario: 60 }], desconto: 0, pagamentos: [{ meio: 'Pix', valor: 90 }] }), 'A quantidade de cada item deve ficar entre 1 e 100.000.')

// Dinheiro só em centavos: o que é conferido é o que fica gravado (sem "fechar" com 33,333 + 33,333 + 33,334)
assert.equal(centavos(33.333), 33.33)
assert.equal(centavos(null), null)
assert.ok(Number.isNaN(centavos(NaN)))
const cem = { itens: [{ nome: 'Peça', quantidade: 1, precoUnitario: 100 }], desconto: 0, data: hoje, pagamentos: [{ meio: 'Pix', valor: 100 }] }
assert.equal(validarVenda(cem), null)
assert.match(validarVenda({ ...cem, pagamentos: [{ meio: 'Pix', valor: 33.333 }, { meio: 'Pix', valor: 33.333 }, { meio: 'Dinheiro', valor: 33.334 }] }), /2 casas/)
assert.match(validarVenda({ ...cem, pagamentos: [{ meio: 'Pix', valor: 50.005 }, { meio: 'Pix', valor: 49.995 }] }), /2 casas/)
assert.match(validarVenda({ ...cem, itens: [{ nome: 'Peça', quantidade: 3, precoUnitario: 10.555 }], pagamentos: [{ meio: 'Pix', valor: 31.67 }] }), /2 casas/)
assert.match(validarVenda({ ...cem, desconto: 0.555, pagamentos: [{ meio: 'Pix', valor: 99.45 }] }), /2 casas/)
assert.match(validarVenda({ ...cem, pagamentos: [{ meio: 'Dinheiro', valor: 100, recebido: 100.005 }] }), /2 casas/)
assert.equal(validarVenda({ ...cem, itens: [{ nome: 'Peça', quantidade: 1, precoUnitario: 0.1 + 0.2 }], pagamentos: [{ meio: 'Pix', valor: 0.3 }] }), null, '0,1 + 0,2 continua sendo 0,30')
// Editar detalhes depois de registrada só confere o que muda (cliente, local, nota, observações)
assert.equal(validarDetalhesVenda({ clienteNome: 'Ana', local: 'Feira', notaFiscal: { emitida: true, numero: '12' }, observacoes: '' }), null)
assert.match(validarDetalhesVenda({ clienteNome: 'x'.repeat(121) }), /120/)
assert.match(validarDetalhesVenda({ observacoes: 'x'.repeat(501) }), /500/)

// ---------- Situação e caixa do dia ----------
const paga = { numero: 1, data: hoje, total: 90, pagamentos: [{ meio: 'Dinheiro', valor: 40 }, { meio: 'Pix', valor: 50 }] }
const devolvida = { numero: 2, data: hoje, total: 30, pagamentos: [{ meio: 'Cartão de débito', valor: 30 }], cancelada: true, cancelamento: { tipo: 'devolucao', data: hoje, estornos: [{ meio: 'Cartão de débito', valor: 30 }] } }
const engano = { numero: 3, data: hoje, total: 500, pagamentos: [{ meio: 'Pix', valor: 500 }], cancelada: true, cancelamento: { tipo: 'engano' } }
assert.equal(situacaoVenda(paga).valor, 'paga')
assert.equal(situacaoVenda(devolvida).valor, 'devolvida')
assert.equal(situacaoVenda(engano).valor, 'engano')
assert.ok(vendaValida(paga) && !vendaValida(devolvida) && !vendaValida(engano))
assert.ok(dinheiroEntrou(devolvida) && !dinheiroEntrou(engano))
assert.deepEqual(estornoPadrao(paga), [{ meio: 'Dinheiro', valor: 40 }, { meio: 'Pix', valor: 50 }])
const dia = resumoDoDia([paga, devolvida, engano], hoje)
assert.equal(dia.vendas, 2, 'a devolvida aconteceu hoje; a lançada por engano não conta')
assert.equal(dia.bruto, 120)
assert.equal(dia.vendido, 90, 'já sem a devolução de hoje')
assert.deepEqual(dia.porMeio, { Dinheiro: 40, Pix: 50, 'Cartão de débito': 0 })
assert.equal(dia.estornado, 30)

// ---------- Mensagem do WhatsApp ----------
const msg = mensagemVenda({ ...paga, clienteNome: 'Ana Souza', itens: [{ nome: 'Vaso', quantidade: 2, precoUnitario: 45 }], troco: 0, notaFiscal: { emitida: true, numero: '88' } }, { negocio: { nome: 'Ateliê' } })
assert.ok(msg.startsWith('Olá, Ana! Obrigado pela compra.'))
assert.ok(msg.includes('Venda V-0001'))
assert.ok(msg.includes('Nota fiscal nº 88'))
assert.ok(msg.endsWith('Ateliê'))

// ---------- Financeiro com vendas presenciais ----------
const ts = (iso, h = 12) => new Date(`${iso}T${String(h).padStart(2, '0')}:00:00`).getTime()
const v = (n, data, extra) => ({ id: `v${n}`, numero: n, data, criadoEm: ts(data, 15), clienteNome: '', cancelada: false, cancelamento: null, ...extra })
const fin = analisarFinanceiro(
  {
    produtos: {},
    orcamentos: {},
    pedidos: {
      p1: { id: 'p1', numero: 1, clienteNome: 'Cliente', criadoEm: ts('2026-05-03'), etapa: 'confirmado', cancelado: false, itens: [{ nome: 'Vaso', quantidade: 1, precoUnitario: 100, custoUnitario: 40 }], valorEnvio: 0, desconto: 0, total: 100, recebimentos: [{ valor: 100, data: '2026-05-03', meio: 'Pix' }], devolucoes: [] },
    },
    vendas: {
      v1: v(1, '2026-05-03', { itens: [{ nome: 'Chaveiro', quantidade: 2, precoUnitario: 25, custoUnitario: 5 }], subtotal: 50, desconto: 0, total: 50, pagamentos: [{ meio: 'Dinheiro', valor: 20, recebido: 20 }, { meio: 'Pix', valor: 30 }], notaFiscal: { emitida: false } }),
      v2: v(2, '2026-05-10', { itens: [{ nome: 'Vaso', quantidade: 1, precoUnitario: 80, custoUnitario: 30 }], subtotal: 80, desconto: 10, total: 70, pagamentos: [{ meio: 'Cartão de crédito', valor: 70, parcelas: 2 }], notaFiscal: { emitida: true, numero: '12' } }),
      // devolvida em junho: sai das vendas de maio, mas a entrada de maio e o estorno de junho ficam no caixa
      v3: v(3, '2026-05-20', { itens: [{ nome: 'Kit', quantidade: 1, precoUnitario: 40, custoUnitario: 10 }], subtotal: 40, desconto: 0, total: 40, pagamentos: [{ meio: 'Cartão de débito', valor: 40 }], cancelada: true, cancelamento: { tipo: 'devolucao', data: '2026-06-02', motivo: 'defeito', estornos: [{ meio: 'Cartão de débito', valor: 40 }] } }),
      // lançada por engano: não entra em nada
      v4: v(4, '2026-05-21', { itens: [{ nome: 'Kit', quantidade: 10, precoUnitario: 40 }], subtotal: 400, desconto: 0, total: 400, pagamentos: [{ meio: 'Pix', valor: 400 }], cancelada: true, cancelamento: { tipo: 'engano', motivo: 'digitei errado' } }),
      v5: v(5, '2026-06-05', { itens: [{ nome: 'Vaso', quantidade: 1, precoUnitario: 60, custoUnitario: 20 }], subtotal: 60, desconto: 0, total: 60, pagamentos: [{ meio: 'Pix', valor: 60 }] }),
    },
  },
  { impostoPct: 0.1 },
  { de: '2026-05-01', ate: '2026-05-31' },
)
const t = fin.totais
assert.equal(t.pedidos, 1)
assert.equal(t.presenciais, 3, 'a devolvida em junho conta em maio (o mês fechado não muda); a de engano e a de junho não')
assert.equal(t.presenciaisCanceladas, 1, 'só a lançada por engano')
assert.equal(t.devolucoesPresenciais, 0, 'a devolução é de junho')
perto(t.vendidoPresencial, 160, 'vendido presencial')
perto(t.devolvidoPresencial, 0, 'devolvido presencial')
perto(t.vendidoPedidos, 100, 'vendido em pedidos')
perto(t.vendido, 260, 'vendido total')
perto(t.recebido, 100 + 50 + 70 + 40, 'recebido em maio (caixa)')
perto(t.devolvido, 0, 'o estorno é de junho')
perto(t.comNota, 70, 'com nota')
perto(t.semNota, 90, 'sem nota')
perto(t.ticket, 260 / 4, 'ticket médio')
// lucro: pedido 100 − 10 − 40 = 50; v1 50 − 5 − 10 = 35; v2 70 − 7 − 30 = 33; v3 40 − 4 − 10 = 26
perto(t.lucro, 144, 'lucro estimado')
assert.equal(fin.vendas.length, 3)
assert.ok(fin.vendas.every((x) => x.tipo === 'venda'))
assert.equal(fin.vendasCanceladas.length, 1)
assert.equal(fin.itens.filter((x) => x.origem === 'presencial').length, 3)
const porMeio = Object.fromEntries(fin.porMeio.map((x) => [x.meio, x.liquido]))
assert.deepEqual(porMeio, { Dinheiro: 20, Pix: 130, 'Cartão de débito': 40, 'Cartão de crédito': 70 })
assert.deepEqual(fin.porMeio.map((x) => x.meio), ['Pix', 'Dinheiro', 'Cartão de crédito', 'Cartão de débito'], 'na ordem dos meios de pagamento')
assert.equal(fin.movimentos.filter((m) => m.origem === 'venda').length, 4, 'v1 (2 formas) + v2 + v3; a lançada por engano não entra')
const dia3 = fin.caixa.find((d) => d.data === '2026-05-03')
perto(dia3.presencial, 50, 'caixa do dia 3: vendas presenciais')
perto(dia3.pedidos, 100, 'caixa do dia 3: pedidos')
perto(dia3.porMeio.Pix, 130, 'caixa do dia 3: Pix')
perto(dia3.saldo, 150, 'saldo do dia 3')

// Junho: a devolução da venda de maio entra negativa (vendas e caixa); a venda de junho conta
const v3 = { ...v(3, '2026-05-20', {}), ...fin.vendas.find((x) => x.v.numero === 3).v }
const jun = analisarFinanceiro({ produtos: {}, orcamentos: {}, pedidos: {}, vendas: { v3, v5: { id: 'v5', numero: 5, data: '2026-06-05', criadoEm: ts('2026-06-05'), itens: [{ nome: 'Vaso', quantidade: 1, precoUnitario: 60, custoUnitario: 20 }], desconto: 0, total: 60, pagamentos: [{ meio: 'Pix', valor: 60 }] } } }, { impostoPct: 0 }, { de: '2026-06-01', ate: '2026-06-30' })
perto(jun.totais.vendidoPresencial, 60, 'venda de junho')
perto(jun.totais.devolvidoPresencial, 40, 'devolução em junho')
perto(jun.totais.vendido, 20, 'vendido de junho já sem a devolução')
perto(jun.totais.devolvido, 40, 'estorno no caixa de junho')
perto(jun.totais.liquido, 20, 'líquido de junho')
perto(jun.totais.lucro, 40 - 30, 'lucro de junho: venda de junho − lucro da venda devolvida')
assert.equal(jun.totais.devolucoesPresenciais, 1)
const linhaDev = jun.vendas.find((x) => x.tipo === 'devolucao')
assert.ok(linhaDev && linhaDev.total === -40 && linhaDev.qtd === -1 && linhaDev.data === '2026-06-02', 'linha negativa na data da devolução')
assert.ok(jun.itens.some((x) => x.origem === 'devolucao' && x.qtd === -1), 'item devolvido negativo')

// ---------- Planilha fecha centavo a centavo ----------
assert.deepEqual(ratearCentavos(1, [10, 10, 10]), [0.34, 0.33, 0.33])
assert.deepEqual(ratearCentavos(-1, [10, 10, 10]), [-0.34, -0.33, -0.33])
assert.deepEqual(ratearCentavos(0, [10, 10]), [0, 0])
assert.deepEqual(ratearCentavos(5, [0, 0]), [0, 0])
assert.deepEqual(ratearCentavos(0.01, [1, 1, 1]), [0.01, 0, 0])
let semente = 7
const sorte = () => (semente = (semente * 1103515245 + 12345) % 2147483648) / 2147483648
const escolha = (lista) => lista[Math.floor(sorte() * lista.length)]
const emCent = (x) => x === null || Math.abs(round2(x) - x) < 1e-9
for (let i = 0; i < 400; i++) {
  const pesos = Array.from({ length: 1 + Math.floor(sorte() * 6) }, () => escolha([0, 0.01, 0.1, 1.15, 10, 33.33, 19.99, 250]))
  const valor = round2(sorte() * 300)
  const partes = ratearCentavos(valor, pesos)
  const soma = pesos.reduce((s, w) => s + w, 0)
  assert.equal(round2(partes.reduce((s, x) => s + x, 0)), soma > 0 ? valor : 0, 'o rateio soma o valor')
  partes.forEach((x, j) => {
    assert.ok(emCent(x), 'cada parte em centavos')
    if (soma > 0) assert.ok(Math.abs(x - (valor * pesos[j]) / soma) < 0.01 + 1e-9, 'cada parte a menos de 1 centavo da conta exata')
  })
}
// Desconto de R$ 1,00 em 3 itens de R$ 10 e imposto de 6% em vendas de R$ 10,25: cada linha em centavos e o Resumo é a soma das linhas
for (let rodada = 0; rodada < 120; rodada++) {
  const pedidos = {}
  const vendas = {}
  for (let n = 1; n <= 8; n++) {
    const itens = Array.from({ length: 1 + Math.floor(sorte() * 3) }, (_, j) => ({ nome: `I${j}`, quantidade: 1 + Math.floor(sorte() * 3), precoUnitario: escolha([0.1, 0.7, 1.15, 10, 10.05, 10.25, 33.33, 19.99]), ...(sorte() < 0.8 ? { custoUnitario: escolha([0.03, 1.1, 2.5, 3.333]) } : {}) }))
    const subtotal = round2(itens.reduce((s, it) => s + it.quantidade * it.precoUnitario, 0))
    const desconto = sorte() < 0.5 ? descontoEmReais(subtotal, { tipo: 'pct', valor: escolha([5, 10, 12.5, 33]) }) : 0
    const total = round2(subtotal - desconto)
    const data = `2026-05-${String(1 + Math.floor(sorte() * 28)).padStart(2, '0')}`
    if (sorte() < 0.4) {
      pedidos[`p${n}`] = { id: `p${n}`, numero: n, clienteNome: 'C', criadoEm: ts(data), etapa: 'confirmado', cancelado: false, itens, valorEnvio: 0, desconto, total, recebimentos: [{ valor: total, data, meio: 'Pix' }], devolucoes: [] }
    } else {
      const devolve = sorte() < 0.3
      vendas[`v${n}`] = v(n, data, { itens, subtotal, desconto, total, pagamentos: [{ meio: escolha(['Pix', 'Dinheiro', 'Cartão de débito']), valor: total }], notaFiscal: { emitida: sorte() < 0.5 }, ...(devolve ? { cancelada: true, cancelamento: { tipo: 'devolucao', data: '2026-05-28', estornos: [{ meio: 'Pix', valor: total }] } } : {}) })
    }
  }
  const f = analisarFinanceiro({ produtos: {}, orcamentos: {}, pedidos, vendas }, { impostoPct: escolha([0, 0.06, 0.155]) }, { de: '2026-05-01', ate: '2026-05-31' })
  const soma = (lista, k) => round2(lista.reduce((s, x) => s + (x[k] ?? 0), 0))
  const linhas = [...f.pedidos, ...f.vendas]
  for (const x of [...linhas, ...f.itens]) for (const k of ['subtotal', 'desconto', 'total', 'custo', 'imposto', 'lucro']) if (k in x) assert.ok(emCent(x[k]), `${k} em centavos (${x[k]})`)
  assert.equal(soma(linhas, 'total'), f.totais.vendido, 'vendido = soma das linhas')
  assert.equal(soma(linhas, 'desconto'), f.totais.descontos, 'descontos = soma das linhas')
  assert.equal(soma(f.itens, 'desconto'), f.totais.descontos, 'descontos = soma do desconto rateado dos itens')
  assert.equal(soma(f.itens, 'total'), f.totais.produtos, 'produtos = soma dos itens')
  assert.equal(soma(linhas, 'imposto'), f.totais.imposto, 'imposto = soma das linhas')
  assert.equal(soma(linhas, 'lucro'), f.totais.lucro, 'lucro = soma das linhas')
  for (const x of linhas) {
    if (x.lucro === null) continue
    const ref = x.p || x.v
    const origem = x.p ? 'pedido' : x.tipo === 'venda' ? 'presencial' : 'devolucao'
    const dele = f.itens.filter((it) => it.ref === ref && it.origem === origem)
    assert.equal(soma(dele, 'lucro'), x.lucro, 'lucro dos itens = lucro da linha')
  }
}

// ---------- Dados de exemplo coerentes ----------
const ex = dadosExemplo()
assert.equal(ex.vendas.length, 4)
for (const x of ex.vendas) {
  perto(x.subtotal - x.desconto, x.total, `${codigoVenda(x)}: subtotal − desconto`)
  perto(somaPagamentos(x.pagamentos), x.total, `${codigoVenda(x)}: pagamento fecha com o total`)
  assert.equal(validarVenda(x, '9999-12-31'), null, `${codigoVenda(x)} válida`)
}
assert.equal(ex.config.numeracao.proximoVenda, 5)

console.log('Venda presencial: todos os testes passaram.')
