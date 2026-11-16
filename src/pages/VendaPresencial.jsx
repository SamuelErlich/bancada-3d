import { useEffect, useMemo, useRef, useState } from 'react'
import { useStore, useToast } from '../store.jsx'
import { Btn, Busca, Vazio, Modal, Numero, Texto, Check, Aviso, Pill, Selecao, Seg, NumInput, Miniatura, Field, Imagem } from '../components/ui.jsx'
import Icon from '../components/Icon.jsx'
import { SeletorCliente } from '../components/Cliente.jsx'
import ModalWhats from '../components/Whats.jsx'
import { ModalNumeracao } from './Orcamentos.jsx'
import { precificar } from '../lib/pricing.js'
import { MEIOS_PAGAMENTO } from '../lib/defaults.js'
import { contem, fmtBRL, fmtData, fmtDataHora, fmtNum, hojeISO, n0, novoId, plural, round2, soDigitos } from '../lib/format.js'
import { intervaloDe } from '../lib/financeiro.js'
import { pdfComprovante } from '../lib/pdf.js'
import { compartilharOuBaixar } from '../lib/files.js'
import {
  CONSUMIDOR_FINAL,
  MAX_PARCELAS,
  MEIOS_PRESENCIAL,
  centavos,
  codigoVenda,
  curtoMeio,
  dataHoraVenda,
  descontoEmReais,
  estornoPadrao,
  estornosDe,
  horaVenda,
  mensagemVenda,
  nomeCliente,
  novoPagamento,
  resumoDoDia,
  resumoItensVenda,
  resumoPagamentos,
  rotuloPagamento,
  rotuloVenda,
  situacaoVenda,
  somaPagamentos,
  subtotalVenda,
  sugestoesTroco,
  trocoDe,
  validarDetalhesVenda,
  validarVenda,
  resumoPeriodo,
} from '../lib/vendas.js'

function registro(tipo, extra = {}) {
  return { id: novoId(), tipo, em: Date.now(), ...extra }
}

const ordemMeio = (meio) => {
  const i = MEIOS_PAGAMENTO.indexOf(meio)
  return i < 0 ? 99 : i
}

/** Gera o comprovante em PDF (bobina de 80 mm) e abre o compartilhar / baixa. */
async function gerarComprovante(v, dados, api) {
  const imagens = {}
  const neg = dados.config.negocio || {}
  if (neg.usarLogo !== false && neg.logoId) {
    const url = await api.lerImagem(neg.logoId).catch(() => null)
    if (url) imagens[neg.logoId] = url
  }
  const blob = await pdfComprovante(v, dados.config, imagens)
  return compartilharOuBaixar(`comprovante-${codigoVenda(v).toLowerCase()}.pdf`, blob, `Comprovante ${codigoVenda(v)}`)
}

function itemDoProduto(p, res, tabela) {
  return {
    chave: novoId(),
    produtoId: p.id,
    nome: p.nome,
    sku: p.sku || '',
    quantidade: 1,
    precoUnitario: round2(tabela === 'atacado' ? res.precoAtacado : res.preco),
    custoUnitario: Number.isFinite(res.total) && res.total > 0 ? round2(res.total) : null,
    fotoId: p.fotoId || null,
  }
}

// ---------- Campos de pagamento ----------

function CampoDinheiro({ pag, valor, onMuda }) {
  const sugestoes = sugestoesTroco(valor)
  const menor = Number.isFinite(pag.recebido) && pag.recebido < valor - 0.004
  return (
    <div className="pdv-dinheiro">
      <Numero
        rotulo="Recebido em dinheiro"
        prefixo="R$"
        valor={pag.recebido}
        onMuda={(v) => onMuda({ recebido: v })}
        casas={2}
        placeholder="opcional, para o troco"
        erro={menor ? 'Menor que o valor em dinheiro.' : Number.isNaN(pag.recebido) ? 'Revise o valor.' : null}
      />
      {valor > 0 && (
        <div className="chip-row" role="group" aria-label="Valor recebido">
          <button type="button" className="chip" aria-pressed={pag.recebido === round2(valor)} onClick={() => onMuda({ recebido: round2(valor) })}>
            Exato
          </button>
          {sugestoes.map((s) => (
            <button key={s} type="button" className="chip" aria-pressed={pag.recebido === s} onClick={() => onMuda({ recebido: s })}>
              {fmtBRL(s)}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

function CampoParcelas({ pag, valor, onMuda }) {
  const n = Math.max(1, Math.floor(n0(pag.parcelas)) || 1)
  return (
    <Selecao
      rotulo="Parcelas no crédito"
      valor={String(n)}
      onMuda={(v) => onMuda({ parcelas: Number(v) })}
      opcoes={Array.from({ length: MAX_PARCELAS }, (_, i) => ({ valor: String(i + 1), rotulo: i === 0 ? 'À vista (1×)' : `${i + 1}× de ${fmtBRL(valor / (i + 1))}` }))}
      dica="Fica registrado para conferir com a maquininha."
    />
  )
}

function EscolhaMeio({ meio, onMuda }) {
  return (
    <div className="pdv-meios" role="group" aria-label="Forma de pagamento">
      {MEIOS_PRESENCIAL.map((m) => (
        <button key={m.valor} type="button" className="pdv-meio" aria-pressed={meio === m.valor} onClick={() => onMuda(m.valor)}>
          <Icon nome={m.icone} tamanho={18} />
          {m.curto}
        </button>
      ))}
    </div>
  )
}

// Montado só quando abre (os campos começam vazios a cada vez, sem limpar depois do que já foi digitado).
function ModalAvulso({ aberto, onFechar, onAdicionar }) {
  const [nome, setNome] = useState('')
  const [qtd, setQtd] = useState(1)
  const [preco, setPreco] = useState(null)
  const [custo, setCusto] = useState(null)
  const [tentou, setTentou] = useState(false)
  const erros = {
    nome: !nome.trim() ? 'Descreva o item.' : null,
    qtd: !(Number.isInteger(qtd) && qtd >= 1 && qtd <= 100000) ? 'Use um número inteiro a partir de 1.' : null,
    preco: !(Number.isFinite(preco) && preco >= 0) ? 'Informe o preço.' : null,
    custo: custo !== null && !(Number.isFinite(custo) && custo >= 0) ? 'Revise o custo.' : null,
  }
  const adicionar = () => {
    setTentou(true)
    if (Object.values(erros).some(Boolean)) return
    onAdicionar({ chave: novoId(), produtoId: null, nome: nome.trim(), sku: '', quantidade: qtd, precoUnitario: round2(preco), custoUnitario: custo === null ? null : round2(custo), fotoId: null, avulso: true })
    onFechar()
  }
  return (
    <Modal
      aberto={aberto}
      onFechar={onFechar}
      titulo="Item avulso"
      subtitulo="Para o que não está no catálogo: uma peça sob medida, um serviço rápido, um acessório."
      rodape={
        <>
          <Btn onClick={onFechar}>Cancelar</Btn>
          <Btn variante="primary" onClick={adicionar}>
            Adicionar à venda
          </Btn>
        </>
      }
    >
      <Texto rotulo="Descrição" valor={nome} onMuda={setNome} maxLength={120} erro={tentou ? erros.nome : null} placeholder="Ex.: Chaveiro com nome" />
      <div className="grid-3">
        <Numero rotulo="Quantidade" valor={qtd} onMuda={(v) => setQtd(Number.isFinite(v) ? Math.floor(v) : v)} casas={0} erro={tentou ? erros.qtd : null} />
        <Numero rotulo="Preço unitário" prefixo="R$" valor={preco} onMuda={setPreco} casas={2} erro={tentou ? erros.preco : null} />
        <Numero rotulo="Custo unitário (opcional)" prefixo="R$" valor={custo} onMuda={setCusto} casas={2} erro={tentou ? erros.custo : null} dica="Entra no lucro estimado." />
      </div>
    </Modal>
  )
}

// ---------- Nova venda ----------

function NovaVenda({ params, ir }) {
  const { dados, ctx, api } = useStore()
  const toast = useToast()
  const cfgVP = dados.config.vendaPresencial || {}
  const meioInicial = MEIOS_PRESENCIAL.some((m) => m.valor === cfgVP.ultimoMeio) ? cfgVP.ultimoMeio : 'Pix'
  const semCliente = { clienteId: null, clienteNome: '', clienteContato: '', livre: false }
  const [tabela, setTabela] = useState(cfgVP.tabela === 'atacado' ? 'atacado' : 'varejo')
  const [itens, setItens] = useState([])
  const [busca, setBusca] = useState('')
  const [foraCatalogo, setForaCatalogo] = useState(false)
  const [desc, setDesc] = useState({ tipo: 'valor', valor: null })
  const [pags, setPags] = useState(() => [novoPagamento(meioInicial)])
  const [dividir, setDividir] = useState(false)
  const [cli, setCli] = useState(() => {
    const c = params?.clienteId ? dados.clientes[params.clienteId] : null
    return c ? { clienteId: c.id, clienteNome: c.nome, clienteContato: c.whatsapp || c.email || '', livre: false } : semCliente
  })
  // null = hoje: acompanha a virada do dia (tela aberta numa feira que passa da meia-noite)
  const [dataEscolhida, setDataEscolhida] = useState(null)
  const [local, setLocal] = useState(cfgVP.ultimoLocal || '')
  const [nota, setNota] = useState({ emitida: false, numero: '' })
  const [obs, setObs] = useState('')
  const [avulso, setAvulso] = useState(false)
  const [confirmando, setConfirmando] = useState(false)
  const [feita, setFeita] = useState(null)
  const [whats, setWhats] = useState(false)
  const [gerando, setGerando] = useState(false)
  const [tentou, setTentou] = useState(false)
  const vendaRef = useRef(null)
  const hoje = hojeISO()
  const data = dataEscolhida ?? hoje

  // A tela de "venda registrada" só aceita toques depois de um instante: um toque duplo em
  // "Recebi · registrar venda" não pode cair em "Nova venda" e sumir com o troco da tela.
  const [armado, setArmado] = useState(false)
  useEffect(() => {
    setArmado(false)
    if (!feita) return undefined
    const t = setTimeout(() => setArmado(true), 450)
    return () => clearTimeout(t)
  }, [feita])
  const espera = armado ? '' : 'armando'

  const subtotal = subtotalVenda(itens)
  const descontoR = descontoEmReais(subtotal, desc)
  const total = round2(Math.max(0, subtotal - descontoR))
  const pagamentos = dividir ? pags : [{ ...pags[0], valor: total }]
  const pago = somaPagamentos(pagamentos)
  const falta = round2(total - pago)
  const troco = trocoDe(pagamentos)
  const qtdItens = itens.reduce((s, it) => s + (Number.isFinite(it.quantidade) ? it.quantidade : 0), 0)
  const erroDesc =
    desc.valor !== null && !Number.isFinite(desc.valor)
      ? 'Revise o desconto.'
      : Number.isFinite(desc.valor) && desc.valor < 0
        ? 'O desconto não pode ser negativo.'
        : desc.tipo === 'pct' && Number.isFinite(desc.valor) && desc.valor > 100
          ? 'O desconto vai de 0% a 100%.'
          : null
  const candidato = { itens, desconto: descontoR, total, data, pagamentos, clienteNome: cli.clienteNome, local, notaFiscal: nota, observacoes: obs }
  const erro = erroDesc || validarVenda(candidato, hoje)
  // erro que não se resolve na janela de confirmação (itens, desconto, data, detalhes)
  const erroForaDoPagamento = erroDesc || validarVenda({ ...candidato, pagamentos: [{ meio: 'Pix', valor: total }] }, hoje)

  const produtos = useMemo(
    () =>
      Object.values(dados.produtos)
        .filter((p) => foraCatalogo || p.noCatalogo)
        .filter((p) => contem(p.nome, busca) || contem(p.sku, busca))
        .sort((a, b) => String(a.nome || '').localeCompare(String(b.nome || ''), 'pt-BR'))
        .map((p) => ({ p, res: precificar(p, ctx) })),
    [dados.produtos, ctx, busca, foraCatalogo],
  )
  const temForaCatalogo = Object.values(dados.produtos).some((p) => !p.noCatalogo)
  const noCarrinho = useMemo(() => {
    const m = {}
    for (const it of itens) if (it.produtoId) m[it.produtoId] = (m[it.produtoId] || 0) + (Number.isFinite(it.quantidade) ? it.quantidade : 0)
    return m
  }, [itens])
  const locais = useMemo(() => {
    const vistos = []
    for (const v of Object.values(dados.vendas).sort((a, b) => (b.criadoEm || 0) - (a.criadoEm || 0))) {
      const l = String(v.local || '').trim()
      if (l && !vistos.includes(l)) vistos.push(l)
      if (vistos.length >= 8) break
    }
    return vistos
  }, [dados.vendas])

  const adicionar = (p, res) =>
    setItens((lista) => {
      const i = lista.findIndex((it) => it.produtoId === p.id)
      if (i >= 0) return lista.map((it, j) => (j === i ? { ...it, quantidade: (Number.isInteger(it.quantidade) ? it.quantidade : 0) + 1 } : it))
      return [...lista, itemDoProduto(p, res, tabela)]
    })
  // Enter na busca (ou leitor de código de barras com o SKU): adiciona o produto do SKU exato ou o único encontrado.
  const adicionarPelaBusca = (texto) => {
    const t = String(texto || '').trim().toUpperCase()
    if (!t) return
    const exato = produtos.find(({ p }) => String(p.sku || '').toUpperCase() === t)
    const alvo = exato || (produtos.length === 1 ? produtos[0] : null)
    if (alvo) {
      adicionar(alvo.p, alvo.res)
      setBusca('')
    } else if (!produtos.length) toast('Nenhum produto com esse nome ou SKU.', 'bad')
  }
  // Preços e pagamentos entram em centavos já na digitação: o que aparece, o que é conferido e o que fica gravado é o mesmo valor.
  const mudarItem = (chave, campos) => {
    const c = 'precoUnitario' in campos ? { ...campos, precoUnitario: centavos(campos.precoUnitario) } : campos
    setItens((lista) => lista.map((it) => (it.chave === chave ? { ...it, ...c } : it)))
  }
  const remover = (chave) => setItens((lista) => lista.filter((it) => it.chave !== chave))
  const aplicarTabela = (t) => {
    setTabela(t)
    setItens((lista) =>
      lista.map((it) => {
        const p = it.produtoId ? dados.produtos[it.produtoId] : null
        if (!p) return it
        const r = precificar(p, ctx)
        return { ...it, precoUnitario: round2(t === 'atacado' ? r.precoAtacado : r.preco) }
      }),
    )
  }

  const escolherMeio = (meio) => setPags((l) => [{ ...l[0], meio, recebido: meio === 'Dinheiro' ? l[0].recebido : null, parcelas: meio === 'Cartão de crédito' ? l[0].parcelas || 1 : 1 }])
  const mudarPag = (id, campos) => {
    const c = { ...campos }
    if ('valor' in c) c.valor = centavos(c.valor)
    if ('recebido' in c) c.recebido = centavos(c.recebido)
    setPags((l) => l.map((p) => (p.id === id ? { ...p, ...c } : p)))
  }
  const comecarDividir = () => {
    setPags((l) => [{ ...l[0], valor: total }, novoPagamento(l[0].meio === 'Dinheiro' ? 'Pix' : 'Dinheiro', null)])
    setDividir(true)
  }
  const voltarUmaForma = () => {
    setPags((l) => [{ ...l[0], valor: null }])
    setDividir(false)
  }
  const outraForma = () =>
    setPags((l) => {
      const usados = new Set(l.map((p) => p.meio))
      const meio = MEIOS_PRESENCIAL.find((m) => !usados.has(m.valor))?.valor || 'Outro'
      return [...l, novoPagamento(meio, falta > 0 ? falta : null)]
    })
  const completar = () => setPags((l) => l.map((p, i) => (i === l.length - 1 ? { ...p, valor: round2(n0(p.valor) + falta) } : p)))

  const finalizar = () => {
    setTentou(true)
    if (erroForaDoPagamento) {
      toast(erroForaDoPagamento, 'bad')
      vendaRef.current?.scrollIntoView({ block: 'start', behavior: 'smooth' })
      return
    }
    setConfirmando(true)
  }

  const registrar = () => {
    if (erro) return
    const numero = api.reservarNumero('venda')
    const doc = api.salvar('vendas', {
      numero,
      data: dataEscolhida ?? hojeISO(),
      clienteId: cli.clienteId || null,
      clienteNome: String(cli.clienteNome || '').trim(),
      clienteContato: String(cli.clienteContato || '').trim(),
      itens: itens.map(({ chave, ...it }) => ({ ...it, nome: String(it.nome || '').trim(), precoUnitario: round2(it.precoUnitario) })),
      tabela,
      subtotal,
      desconto: descontoR,
      total,
      pagamentos: pagamentos.map((p) => {
        const reg = { id: p.id || novoId(), meio: p.meio, valor: round2(p.valor) }
        if (p.meio === 'Dinheiro' && Number.isFinite(p.recebido)) reg.recebido = round2(p.recebido)
        if (p.meio === 'Cartão de crédito') reg.parcelas = Math.max(1, Math.floor(n0(p.parcelas)) || 1)
        return reg
      }),
      troco,
      local: local.trim(),
      notaFiscal: { emitida: !!nota.emitida, numero: nota.emitida ? nota.numero.trim() : '' },
      observacoes: obs.trim(),
      cancelada: false,
      cancelamento: null,
      historico: [registro('criada')],
    })
    api.atualizarConfig((c) => ({ ...c, vendaPresencial: { ...c.vendaPresencial, ultimoLocal: local.trim(), tabela, ultimoMeio: pagamentos[0]?.meio || 'Pix' } }))
    setConfirmando(false)
    setFeita(doc)
  }

  const novaVenda = () => {
    const meio = feita?.pagamentos?.[0]?.meio || meioInicial
    setItens([])
    setDesc({ tipo: 'valor', valor: null })
    setPags([novoPagamento(MEIOS_PRESENCIAL.some((m) => m.valor === meio) ? meio : 'Pix')])
    setDividir(false)
    setCli(semCliente)
    setDataEscolhida(null)
    setNota({ emitida: false, numero: '' })
    setObs('')
    setBusca('')
    setTentou(false)
    setWhats(false)
    setFeita(null)
    window.scrollTo(0, 0)
  }

  const comprovante = async () => {
    if (!feita) return
    setGerando(true)
    try {
      const r = await gerarComprovante(feita, dados, api)
      if (r === 'salvo') toast('Comprovante pronto')
    } catch (e) {
      toast(e.message || 'Não foi possível gerar o comprovante.', 'bad')
    } finally {
      setGerando(false)
    }
  }

  const avisoPagamento = Math.abs(falta) < 0.005 ? null : falta > 0 ? `Falta ${fmtBRL(falta)}` : `Passou ${fmtBRL(-falta)}`

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <button type="button" className="linklike muted small" onClick={() => ir('vendas')} style={{ alignSelf: 'flex-start' }}>
            ← Vendas presenciais
          </button>
          <h1>Nova venda presencial</h1>
          <p>O cliente paga na hora: a venda não vira pedido e já entra no financeiro do dia.</p>
        </div>
      </div>

      <div className="pdv">
        <section className="card stack pdv-produtos" aria-label="Produtos">
          <div className="row between">
            <h3>Produtos</h3>
            <Seg
              valor={tabela}
              onMuda={aplicarTabela}
              rotulo="Tabela de preço"
              opcoes={[
                { valor: 'varejo', rotulo: 'Venda direta' },
                { valor: 'atacado', rotulo: 'Atacado' },
              ]}
            />
          </div>
          <div className="row">
            <div className="grow">
              <Busca valor={busca} onMuda={setBusca} onEnter={adicionarPelaBusca} placeholder="Buscar produto ou SKU (Enter adiciona)" />
            </div>
            <Btn icone="mais2" onClick={() => setAvulso(true)}>
              Item avulso
            </Btn>
          </div>
          {temForaCatalogo && (
            <Check marcado={foraCatalogo} onMuda={setForaCatalogo}>
              Mostrar cálculos fora do catálogo
            </Check>
          )}
          {produtos.length ? (
            <div className="pdv-grid">
              {produtos.map(({ p, res }) => (
                <button type="button" key={p.id} className="pdv-tile" onClick={() => adicionar(p, res)} aria-label={`Adicionar ${p.nome}`}>
                  <div className="pdv-foto layers-bg">
                    <Imagem id={p.fotoId} alt="" fallback={<span className="prod-initial">{String(p.nome || '?').charAt(0).toUpperCase()}</span>} />
                  </div>
                  <span className="pdv-nome">{p.nome}</span>
                  <span className="pdv-preco num">{fmtBRL(tabela === 'atacado' ? res.precoAtacado : res.preco)}</span>
                  {noCarrinho[p.id] > 0 && <span className="pdv-badge">{noCarrinho[p.id]}</span>}
                </button>
              ))}
            </div>
          ) : (
            <p className="small muted">{busca ? 'Nenhum produto encontrado.' : 'Seu catálogo está vazio. Use “Item avulso” ou promova cálculos ao catálogo.'}</p>
          )}
        </section>

        <section className="card stack pdv-venda" ref={vendaRef} aria-label="Venda">
          <div className="row between">
            <h3>Venda</h3>
            {itens.length > 0 && <span className="small muted">{plural(qtdItens, 'item', 'itens')}</span>}
          </div>
          {itens.length ? (
            <div className="pdv-itens">
              {itens.map((it) => (
                <div className="pdv-item" key={it.chave}>
                  <div className="pdv-item-top">
                    <div className="grow">
                      <div className="strong small">{it.nome}</div>
                      <div className="tiny muted">{it.avulso ? 'item avulso' : it.sku || 'sem SKU'}</div>
                    </div>
                    <span className="num strong">{fmtBRL(n0(it.quantidade) * n0(it.precoUnitario))}</span>
                    <Btn variante="ghost" tamanho="sm" icone="fechar" aria-label={`Remover ${it.nome}`} onClick={() => remover(it.chave)} />
                  </div>
                  <div className="pdv-item-ctrl">
                    <div className="pdv-qtd">
                      <Btn tamanho="sm" aria-label={`Diminuir ${it.nome}`} onClick={() => mudarItem(it.chave, { quantidade: Math.max(1, (Number.isInteger(it.quantidade) ? it.quantidade : 1) - 1) })}>
                        −
                      </Btn>
                      <NumInput valor={it.quantidade} onMuda={(v) => mudarItem(it.chave, { quantidade: Number.isFinite(v) ? Math.floor(v) : v })} casas={0} aria-label={`Quantidade de ${it.nome}`} />
                      <Btn tamanho="sm" aria-label={`Aumentar ${it.nome}`} onClick={() => mudarItem(it.chave, { quantidade: (Number.isInteger(it.quantidade) ? it.quantidade : 0) + 1 })}>
                        +
                      </Btn>
                    </div>
                    <div className="pdv-preco-in">
                      <NumInput valor={it.precoUnitario} onMuda={(v) => mudarItem(it.chave, { precoUnitario: v })} prefixo="R$" casas={2} aria-label={`Preço unitário de ${it.nome}`} />
                    </div>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <p className="small muted">Toque nos produtos para adicionar à venda.</p>
          )}

          <div className="pdv-desconto">
            <span className="small strong">Desconto</span>
            <Seg
              valor={desc.tipo}
              onMuda={(t) => setDesc({ tipo: t, valor: null })}
              rotulo="Tipo de desconto"
              opcoes={[
                { valor: 'valor', rotulo: 'R$' },
                { valor: 'pct', rotulo: '%' },
              ]}
            />
            <div className="pdv-desc-in">
              <NumInput
                valor={desc.valor}
                onMuda={(v) => setDesc((d) => ({ ...d, valor: d.tipo === 'valor' ? centavos(v) : v }))}
                prefixo={desc.tipo === 'valor' ? 'R$' : undefined}
                unidade={desc.tipo === 'pct' ? '%' : undefined}
                casas={2}
                placeholder="0"
                aria-label={desc.tipo === 'pct' ? 'Desconto em porcentagem' : 'Desconto em reais'}
                invalido={!!erroDesc}
              />
            </div>
          </div>

          <div className="stack-sm" style={{ gap: 0 }}>
            <div className="kv">
              <span>Itens</span>
              <span>{fmtBRL(subtotal)}</span>
            </div>
            {descontoR > 0 && (
              <div className="kv">
                <span>Desconto{desc.tipo === 'pct' && Number.isFinite(desc.valor) ? ` (${fmtNum(desc.valor)}%)` : ''}</span>
                <span>− {fmtBRL(descontoR)}</span>
              </div>
            )}
            <div className="kv pdv-total">
              <span>Total</span>
              <span>{fmtBRL(total)}</span>
            </div>
          </div>

          <div className="stack-sm">
            <span className="label">Pagamento</span>
            {!dividir ? (
              <>
                <EscolhaMeio meio={pags[0].meio} onMuda={escolherMeio} />
                {pags[0].meio === 'Dinheiro' && <CampoDinheiro pag={pags[0]} valor={total} onMuda={(campos) => mudarPag(pags[0].id, campos)} />}
                {pags[0].meio === 'Cartão de crédito' && <CampoParcelas pag={pags[0]} valor={total} onMuda={(campos) => mudarPag(pags[0].id, campos)} />}
                <button type="button" className="linklike small" onClick={comecarDividir} disabled={!(total > 0)} style={{ alignSelf: 'flex-start' }}>
                  Dividir em mais de uma forma
                </button>
              </>
            ) : (
              <>
                {pags.map((p, i) => (
                  <div className="pdv-parte" key={p.id}>
                    <div className="pdv-parte-linha">
                      <select className="select" value={p.meio} onChange={(e) => mudarPag(p.id, { meio: e.target.value, recebido: null, parcelas: 1 })} aria-label={`Forma de pagamento ${i + 1}`}>
                        {MEIOS_PRESENCIAL.map((m) => (
                          <option key={m.valor} value={m.valor}>
                            {m.valor}
                          </option>
                        ))}
                      </select>
                      <NumInput valor={p.valor} onMuda={(v) => mudarPag(p.id, { valor: v })} prefixo="R$" casas={2} aria-label={`Valor ${i + 1} (${p.meio})`} />
                      <Btn variante="ghost" tamanho="sm" icone="fechar" aria-label={`Remover forma ${i + 1}`} disabled={pags.length <= 2} onClick={() => setPags((l) => l.filter((x) => x.id !== p.id))} />
                    </div>
                    {p.meio === 'Dinheiro' && <CampoDinheiro pag={p} valor={n0(p.valor)} onMuda={(campos) => mudarPag(p.id, campos)} />}
                    {p.meio === 'Cartão de crédito' && <CampoParcelas pag={p} valor={n0(p.valor)} onMuda={(campos) => mudarPag(p.id, campos)} />}
                  </div>
                ))}
                <div className="row between">
                  <span className={'small strong ' + (!avisoPagamento ? 'ok-text' : falta > 0 ? 'warn-text' : 'bad-text')}>{avisoPagamento || 'Pagamento fechado'}</span>
                  <div className="actions">
                    {falta > 0.004 && (
                      <Btn tamanho="sm" onClick={completar}>
                        Completar na última
                      </Btn>
                    )}
                    {pags.length < 6 && (
                      <Btn tamanho="sm" icone="mais2" onClick={outraForma}>
                        Outra forma
                      </Btn>
                    )}
                  </div>
                </div>
                <button type="button" className="linklike small muted" onClick={voltarUmaForma} style={{ alignSelf: 'flex-start' }}>
                  Voltar para uma forma só
                </button>
              </>
            )}
          </div>
          {troco > 0 && (
            <div className="pdv-troco" role="status">
              <span>Troco</span>
              <span className="num">{fmtBRL(troco)}</span>
            </div>
          )}
          {tentou && erro && <Aviso tipo="bad">{erro}</Aviso>}
          <Btn variante="primary" icone="check" bloco onClick={finalizar} disabled={!itens.length}>
            Finalizar venda · {fmtBRL(total)}
          </Btn>
        </section>

        <section className="card stack pdv-detalhes" aria-label="Cliente, nota fiscal e detalhes">
          <h3>Cliente, nota fiscal e detalhes</h3>
          <SeletorCliente valor={cli} onMuda={(v) => setCli((x) => ({ ...x, ...v }))} rotulo="Cliente (opcional)" vazio={`${CONSUMIDOR_FINAL} (sem identificar)`} semCliente />
          <div className="grid-2">
            <Field rotulo="Data da venda" htmlFor="vp-data" dica={data !== hoje ? 'Lançando uma venda de outro dia.' : 'Hoje. Mude para lançar uma venda de outro dia.'}>
              <input id="vp-data" type="date" className="input" value={data} max={hoje} onChange={(e) => setDataEscolhida(e.target.value === hojeISO() ? null : e.target.value)} />
            </Field>
            <Texto rotulo="Local ou evento (opcional)" valor={local} onMuda={setLocal} maxLength={60} placeholder="Ex.: Loja, Feira Geek" list="vp-locais" autoComplete="off" />
          </div>
          <datalist id="vp-locais">
            {locais.map((l) => (
              <option key={l} value={l} />
            ))}
          </datalist>
          <Field rotulo="Nota fiscal">
            <Seg
              valor={nota.emitida ? 'com' : 'sem'}
              onMuda={(v) => setNota((n) => ({ ...n, emitida: v === 'com' }))}
              rotulo="Nota fiscal"
              className="seg-solto"
              opcoes={[
                { valor: 'sem', rotulo: 'Sem nota' },
                { valor: 'com', rotulo: 'Com nota emitida' },
              ]}
            />
          </Field>
          {nota.emitida && <Texto rotulo="Número da nota (opcional)" valor={nota.numero} onMuda={(v) => setNota((n) => ({ ...n, numero: v }))} maxLength={30} inputMode="numeric" />}
          <p className="tiny muted">O app não emite nota fiscal. Marque quando você emitir, para o relatório do mês separar as vendas com e sem nota.</p>
          <Texto rotulo="Observações (opcional)" multilinha valor={obs} onMuda={setObs} maxLength={500} />
        </section>
      </div>

      {itens.length > 0 && (
        <div className="mobile-total">
          <div className="stack-sm" style={{ gap: 0, minWidth: 0 }}>
            <span className="tiny" style={{ opacity: 0.7 }}>
              {plural(qtdItens, 'item', 'itens')} · {resumoPagamentos(pagamentos, { curto: true })}
            </span>
            <span className="num strong" style={{ fontSize: '1.15rem' }}>
              {fmtBRL(total)}
            </span>
          </div>
          <Btn variante="primary" tamanho="sm" icone="check" onClick={finalizar}>
            Finalizar
          </Btn>
        </div>
      )}
      <div className="pdv-espaco" aria-hidden="true" />

      {avulso && <ModalAvulso aberto onFechar={() => setAvulso(false)} onAdicionar={(it) => setItens((l) => [...l, it])} />}

      <Modal
        aberto={confirmando}
        onFechar={() => setConfirmando(false)}
        titulo="Confirmar a venda"
        subtitulo="Confira se o pagamento foi recebido. Depois de registrada, itens e valores não mudam."
        rodape={
          <>
            <Btn onClick={() => setConfirmando(false)}>Voltar</Btn>
            <Btn variante="primary" icone="check" disabled={!!erro} onClick={registrar}>
              Recebi · registrar venda
            </Btn>
          </>
        }
      >
        <div className="pdv-confirma">
          <span className="label">Total</span>
          <span className="pdv-confirma-v num">{fmtBRL(total)}</span>
          <span className="small muted">{plural(qtdItens, 'item', 'itens')} · {nomeCliente(cli)}</span>
        </div>
        {!dividir ? (
          <>
            <EscolhaMeio meio={pags[0].meio} onMuda={escolherMeio} />
            {pags[0].meio === 'Dinheiro' && <CampoDinheiro pag={pags[0]} valor={total} onMuda={(campos) => mudarPag(pags[0].id, campos)} />}
            {pags[0].meio === 'Cartão de crédito' && <CampoParcelas pag={pags[0]} valor={total} onMuda={(campos) => mudarPag(pags[0].id, campos)} />}
          </>
        ) : (
          <div className="stack-sm" style={{ gap: 0 }}>
            {pagamentos.map((p) => (
              <div className="kv" key={p.id}>
                <span>{rotuloPagamento(p)}</span>
                <span>{fmtBRL(n0(p.valor))}</span>
              </div>
            ))}
          </div>
        )}
        {troco > 0 && (
          <div className="pdv-troco">
            <span>Troco para o cliente</span>
            <span className="num">{fmtBRL(troco)}</span>
          </div>
        )}
        <p className="small muted">
          {fmtData(data)}
          {local.trim() ? ` · ${local.trim()}` : ''} · {nota.emitida ? `com nota fiscal${nota.numero.trim() ? ` nº ${nota.numero.trim()}` : ''}` : 'sem nota fiscal'}
        </p>
        {erro && <Aviso tipo="bad">{erro}</Aviso>}
      </Modal>

      <Modal
        aberto={!!feita && !whats}
        onFechar={() => armado && novaVenda()}
        titulo={feita ? `${rotuloVenda(feita)} registrada` : ''}
        subtitulo="Já está no financeiro e no relatório do mês."
        rodape={
          <>
            <Btn icone="recibo" className={espera} onClick={comprovante} disabled={gerando || !armado}>
              {gerando ? 'Gerando…' : 'Comprovante'}
            </Btn>
            <Btn icone="whats" className={espera} onClick={() => setWhats(true)} disabled={!armado}>
              WhatsApp
            </Btn>
            <Btn variante="primary" icone="mais2" className={espera} onClick={novaVenda} disabled={!armado}>
              Nova venda
            </Btn>
          </>
        }
      >
        {feita && (
          <>
            <div className="pdv-confirma">
              <span className="label">Total recebido</span>
              <span className="pdv-confirma-v num">{fmtBRL(n0(feita.total))}</span>
              <span className="small muted">{resumoPagamentos(feita.pagamentos)}</span>
            </div>
            {n0(feita.troco) > 0 && (
              <div className="pdv-troco grande">
                <span>Troco</span>
                <span className="num">{fmtBRL(n0(feita.troco))}</span>
              </div>
            )}
            <button type="button" className="linklike small" style={{ alignSelf: 'center' }} disabled={!armado} onClick={() => ir('vendas', { vendaId: feita.id })}>
              Ver a venda registrada
            </button>
          </>
        )}
      </Modal>

      {feita && (
        <ModalWhats
          aberto={whats}
          onFechar={() => setWhats(false)}
          titulo={`Comprovante para ${nomeCliente(feita)}`}
          numero={dados.clientes[feita.clienteId]?.whatsapp || (soDigitos(feita.clienteContato).length >= 10 ? feita.clienteContato : '')}
          mensagem={mensagemVenda(feita, dados.config)}
          aviso={!feita.clienteId && !feita.clienteContato ? 'Venda sem WhatsApp do cliente: digite o número ou abra o WhatsApp e escolha a conversa.' : null}
        />
      )}
    </div>
  )
}

// ---------- Ações da venda registrada ----------

function ModalCancelarVenda({ aberto, onFechar, venda }) {
  const { api } = useStore()
  const toast = useToast()
  const hoje = hojeISO()
  const [tipo, setTipo] = useState(null)
  const [data, setData] = useState(hoje)
  const [como, setComo] = useState('mesmo')
  const [meio, setMeio] = useState('Pix')
  const [motivo, setMotivo] = useState('')
  const total = n0(venda.total)
  const dataOk = !!data && data >= venda.data && data <= hoje
  const valido = !!tipo && !!motivo.trim() && (tipo === 'engano' || dataOk)
  const salvar = () => {
    if (!valido) return
    const base = { tipo, motivo: motivo.trim(), em: Date.now() }
    const cancelamento =
      tipo === 'engano' ? { ...base, data: null, estornos: [] } : { ...base, data, estornos: como === 'mesmo' ? estornoPadrao(venda) : [{ meio, valor: round2(total) }] }
    api.salvar('vendas', {
      ...venda,
      cancelada: true,
      cancelamento,
      historico: [...(venda.historico || []), registro('cancelada', { tipoCancelamento: tipo, motivo: motivo.trim() })],
    })
    toast(tipo === 'engano' ? 'Venda cancelada: lançada por engano' : 'Devolução registrada')
    onFechar()
  }
  return (
    <Modal
      aberto={aberto}
      onFechar={onFechar}
      titulo={`Cancelar a ${rotuloVenda(venda)}?`}
      subtitulo="O registro fica guardado com o motivo e o número não volta."
      rodape={
        <>
          <Btn onClick={onFechar}>Voltar</Btn>
          <Btn variante="danger-solid" disabled={!valido} onClick={salvar}>
            Cancelar venda
          </Btn>
        </>
      }
    >
      <Field rotulo="O que aconteceu?">
        <Seg
          valor={tipo}
          onMuda={setTipo}
          rotulo="Tipo de cancelamento"
          className="seg-solto"
          opcoes={[
            { valor: 'devolucao', rotulo: 'Devolvi o dinheiro' },
            { valor: 'engano', rotulo: 'Lancei por engano' },
          ]}
        />
      </Field>
      {tipo === 'devolucao' && (
        <>
          <p className="small muted">A venda continua no dia em que aconteceu e a devolução de {fmtBRL(total)} entra negativa, nas vendas e no caixa, na data abaixo. Assim o relatório de um mês já fechado não muda.</p>
          <div className="grid-2">
            <Field rotulo="Data da devolução" htmlFor="vp-dev-data" erro={!dataOk ? `Entre ${fmtData(venda.data)} e hoje.` : null}>
              <input id="vp-dev-data" type="date" className="input" value={data} min={venda.data} max={hoje} onChange={(e) => setData(e.target.value)} />
            </Field>
            <Field rotulo="Como devolveu">
              <Seg
                valor={como}
                onMuda={setComo}
                rotulo="Como devolveu"
                className="seg-solto"
                opcoes={[
                  { valor: 'mesmo', rotulo: 'Mesma forma' },
                  { valor: 'outro', rotulo: 'Outra forma' },
                ]}
              />
            </Field>
          </div>
          {como === 'mesmo' ? (
            <p className="small">{estornoPadrao(venda).map((e) => `${e.meio}: ${fmtBRL(e.valor)}`).join(' + ')}</p>
          ) : (
            <Selecao rotulo="Devolvido em" valor={meio} onMuda={setMeio} opcoes={MEIOS_PRESENCIAL.map((m) => ({ valor: m.valor, rotulo: m.valor }))} />
          )}
        </>
      )}
      {tipo === 'engano' && <p className="small muted">Para venda que não aconteceu ou foi registrada errada: ela sai das vendas e do caixa (o dinheiro não entrou). Depois, registre a venda certa.</p>}
      {!tipo && <p className="small muted">Escolha uma opção: a contabilidade trata devolução e lançamento errado de jeitos diferentes.</p>}
      <Texto rotulo="Motivo" valor={motivo} onMuda={setMotivo} maxLength={200} placeholder={tipo === 'engano' ? 'Ex.: valor digitado errado' : 'Ex.: peça com defeito'} />
    </Modal>
  )
}

function ModalReativarVenda({ aberto, onFechar, venda }) {
  const { api } = useStore()
  const toast = useToast()
  const [motivo, setMotivo] = useState('')
  const salvar = () => {
    if (!motivo.trim()) return
    api.salvar('vendas', { ...venda, cancelada: false, cancelamento: null, historico: [...(venda.historico || []), registro('reativada', { motivo: motivo.trim() })] })
    toast('Cancelamento desfeito')
    onFechar()
  }
  return (
    <Modal
      aberto={aberto}
      onFechar={onFechar}
      titulo="Desfazer o cancelamento?"
      subtitulo="A venda volta a ficar paga: a devolução registrada sai das vendas e do caixa."
      rodape={
        <>
          <Btn onClick={onFechar}>Voltar</Btn>
          <Btn variante="primary" disabled={!motivo.trim()} onClick={salvar}>
            Desfazer cancelamento
          </Btn>
        </>
      }
    >
      <Texto rotulo="Motivo" valor={motivo} onMuda={setMotivo} maxLength={200} placeholder="Ex.: cancelei a venda errada" />
    </Modal>
  )
}

function ModalEditarVenda({ aberto, onFechar, venda }) {
  const { api } = useStore()
  const toast = useToast()
  const [cli, setCli] = useState({ clienteId: venda.clienteId || null, clienteNome: venda.clienteNome || '', clienteContato: venda.clienteContato || '', livre: !venda.clienteId && !!venda.clienteNome })
  const [local, setLocal] = useState(venda.local || '')
  const [nota, setNota] = useState({ emitida: !!venda.notaFiscal?.emitida, numero: venda.notaFiscal?.numero || '' })
  const [obs, setObs] = useState(venda.observacoes || '')
  // Só confere o que muda aqui: itens, valores e pagamento ficam como foram registrados.
  const erro = validarDetalhesVenda({ clienteNome: cli.clienteNome, local, notaFiscal: nota, observacoes: obs })
  const salvar = () => {
    if (erro) return
    const novo = {
      ...venda,
      clienteId: cli.clienteId || null,
      clienteNome: String(cli.clienteNome || '').trim(),
      clienteContato: String(cli.clienteContato || '').trim(),
      local: local.trim(),
      notaFiscal: { emitida: !!nota.emitida, numero: nota.emitida ? nota.numero.trim() : '' },
      observacoes: obs.trim(),
    }
    const campos = []
    if (novo.clienteId !== (venda.clienteId || null) || novo.clienteNome !== (venda.clienteNome || '')) campos.push('cliente')
    if (novo.local !== (venda.local || '')) campos.push('local')
    if (novo.notaFiscal.emitida !== !!venda.notaFiscal?.emitida || novo.notaFiscal.numero !== (venda.notaFiscal?.numero || '')) campos.push('nota fiscal')
    if (novo.observacoes !== (venda.observacoes || '')) campos.push('observações')
    if (campos.length) {
      api.salvar('vendas', { ...novo, historico: [...(venda.historico || []), registro('editada', { campos })] })
      toast('Venda atualizada')
    }
    onFechar()
  }
  return (
    <Modal
      aberto={aberto}
      onFechar={onFechar}
      titulo="Cliente, nota fiscal e detalhes"
      subtitulo="Itens, valores e pagamento não mudam. Para corrigir, cancele como “lançada por engano” e registre de novo."
      rodape={
        <>
          <Btn onClick={onFechar}>Cancelar</Btn>
          <Btn variante="primary" disabled={!!erro} onClick={salvar}>
            Salvar
          </Btn>
        </>
      }
    >
      <SeletorCliente valor={cli} onMuda={(v) => setCli((x) => ({ ...x, ...v }))} rotulo="Cliente" vazio={`${CONSUMIDOR_FINAL} (sem identificar)`} semCliente />
      <Field rotulo="Nota fiscal">
        <Seg
          valor={nota.emitida ? 'com' : 'sem'}
          onMuda={(v) => setNota((n) => ({ ...n, emitida: v === 'com' }))}
          rotulo="Nota fiscal"
          className="seg-solto"
          opcoes={[
            { valor: 'sem', rotulo: 'Sem nota' },
            { valor: 'com', rotulo: 'Com nota emitida' },
          ]}
        />
      </Field>
      {nota.emitida && <Texto rotulo="Número da nota (opcional)" valor={nota.numero} onMuda={(v) => setNota((n) => ({ ...n, numero: v }))} maxLength={30} inputMode="numeric" />}
      <Texto rotulo="Local ou evento" valor={local} onMuda={setLocal} maxLength={60} />
      <Texto rotulo="Observações" multilinha valor={obs} onMuda={setObs} maxLength={500} />
      {erro && <Aviso tipo="bad">{erro}</Aviso>}
    </Modal>
  )
}

const DESC_HIST = {
  criada: () => 'Venda registrada',
  cancelada: (h) => (h.tipoCancelamento === 'engano' ? 'Cancelada: lançada por engano' : 'Devolvida ao cliente'),
  reativada: () => 'Cancelamento desfeito',
  editada: (h) => `Detalhes alterados${h.campos?.length ? `: ${h.campos.join(', ')}` : ''}`,
}

function DetalheVenda({ id, ir, onVoltar }) {
  const { dados, api } = useStore()
  const toast = useToast()
  const [modal, setModal] = useState(null)
  const [gerando, setGerando] = useState(false)
  const v = dados.vendas[id]
  if (!v) return <Vazio titulo="Venda não encontrada" texto="Ela pode ter sido apagada com os dados de exemplo." />
  const st = situacaoVenda(v)
  const cliente = v.clienteId ? dados.clientes[v.clienteId] : null
  const estornos = estornosDe(v)
  const devolvido = estornos.reduce((s, e) => s + n0(e.valor), 0)
  const comprovante = async () => {
    setGerando(true)
    try {
      const r = await gerarComprovante(v, dados, api)
      if (r === 'salvo') toast('Comprovante pronto')
    } catch (e) {
      toast(e.message || 'Não foi possível gerar o comprovante.', 'bad')
    } finally {
      setGerando(false)
    }
  }
  return (
    <div className="stack">
      <div className="row between top">
        <div className="stack-sm">
          {onVoltar && (
            <button type="button" className="linklike muted small" onClick={onVoltar} style={{ alignSelf: 'flex-start' }}>
              ← Voltar à lista de vendas
            </button>
          )}
          <div className="row">
            <h2>{rotuloVenda(v)}</h2>
            <Pill tipo={st.tipo}>{st.rotulo}</Pill>
            {v.exemplo && <Pill>Exemplo</Pill>}
          </div>
          <span className="small muted">
            {dataHoraVenda(v)}
            {v.local ? ` · ${v.local}` : ''}
          </span>
        </div>
        <div className="actions">
          <Btn icone="recibo" variante={v.cancelada ? undefined : 'primary'} onClick={comprovante} disabled={gerando}>
            {gerando ? 'Gerando…' : 'Comprovante'}
          </Btn>
          {!v.cancelada && (
            <Btn icone="whats" onClick={() => setModal('whats')}>
              WhatsApp
            </Btn>
          )}
        </div>
      </div>

      {v.cancelada && (
        <Aviso tipo={v.cancelamento?.tipo === 'engano' ? 'warn' : 'bad'}>
          <div className="stack-sm">
            <span>
              {v.cancelamento?.tipo === 'engano'
                ? 'Lançada por engano: não entra nas vendas nem no caixa. O número fica registrado como cancelado.'
                : `Devolvida em ${fmtData(v.cancelamento?.data)}: ${fmtBRL(devolvido)} voltaram ao cliente (${estornos.map((e) => curtoMeio(e.meio)).join(' + ') || 'meio não informado'}). A venda continua no dia dela e a devolução entra negativa no dia da devolução.`}
            </span>
            {v.cancelamento?.motivo && <span className="small">Motivo: {v.cancelamento.motivo}</span>}
            <div>
              <Btn tamanho="sm" variante="ghost" icone="reabrir" onClick={() => setModal('reativar')}>
                Desfazer cancelamento
              </Btn>
            </div>
          </div>
        </Aviso>
      )}

      <div className="grid-2">
        <section className="card stack-sm">
          <h3>Valores e pagamento</h3>
          <div className="kv">
            <span>Itens</span>
            <span>{fmtBRL(subtotalVenda(v.itens))}</span>
          </div>
          {n0(v.desconto) > 0 && (
            <div className="kv">
              <span>Desconto</span>
              <span>− {fmtBRL(n0(v.desconto))}</span>
            </div>
          )}
          <div className="kv strong">
            <span>Total</span>
            <span>{fmtBRL(n0(v.total))}</span>
          </div>
          {(v.pagamentos || []).map((p) => (
            <div key={p.id || p.meio} className="stack-sm" style={{ gap: 0 }}>
              <div className="kv">
                <span>{rotuloPagamento(p)}</span>
                <span className={v.cancelada && v.cancelamento?.tipo === 'engano' ? 'muted' : 'ok-text'}>{fmtBRL(n0(p.valor))}</span>
              </div>
              {p.meio === 'Dinheiro' && Number.isFinite(p.recebido) && p.recebido > n0(p.valor) && (
                <div className="kv">
                  <span>Recebido em dinheiro</span>
                  <span>{fmtBRL(p.recebido)}</span>
                </div>
              )}
            </div>
          ))}
          {n0(v.troco) > 0 && (
            <div className="kv">
              <span>Troco</span>
              <span>{fmtBRL(n0(v.troco))}</span>
            </div>
          )}
          {estornos.map((e, i) => (
            <div className="kv" key={i}>
              <span>Devolvido ({curtoMeio(e.meio)})</span>
              <span className="bad-text">− {fmtBRL(n0(e.valor))}</span>
            </div>
          ))}
        </section>
        <section className="card stack-sm">
          <h3>Cliente e nota fiscal</h3>
          <span className="strong">{nomeCliente(v)}</span>
          {cliente?.whatsapp && <span className="small num">{cliente.whatsapp}</span>}
          {!cliente && v.clienteContato && <span className="small">{v.clienteContato}</span>}
          {cliente && (
            <button type="button" className="linklike small" style={{ alignSelf: 'flex-start' }} onClick={() => ir('clientes', { clienteId: cliente.id })}>
              Ver histórico do cliente
            </button>
          )}
          <hr className="divider" />
          <span className="small">{v.notaFiscal?.emitida ? `Nota fiscal emitida${v.notaFiscal.numero ? ` · nº ${v.notaFiscal.numero}` : ''}` : 'Sem nota fiscal'}</span>
          {v.observacoes && (
            <p className="small" style={{ whiteSpace: 'pre-wrap' }}>
              {v.observacoes}
            </p>
          )}
          <div className="actions">
            <Btn tamanho="sm" icone="editar" onClick={() => setModal('editar')}>
              Editar detalhes
            </Btn>
          </div>
          <p className="tiny muted">Itens, valores e pagamento não mudam depois de registrados. Para corrigir, cancele como “lançada por engano” e registre de novo.</p>
        </section>
      </div>

      <section className="card stack-sm">
        <h3>Itens</h3>
        {(v.itens || []).map((it, i) => (
          <div className="row" key={i} style={{ flexWrap: 'nowrap' }}>
            <Miniatura id={it.fotoId} nome={it.nome} tamanho={36} />
            <div className="grow">
              <div className="strong small">{it.nome}</div>
              <div className="tiny muted num">
                {it.quantidade} × {fmtBRL(n0(it.precoUnitario))}
                {it.avulso ? ' · item avulso' : it.sku ? ` · ${it.sku}` : ''}
              </div>
            </div>
            <span className="num">{fmtBRL(n0(it.quantidade) * n0(it.precoUnitario))}</span>
          </div>
        ))}
      </section>

      <section className="card stack-sm">
        <h3>Histórico</h3>
        <div className="timeline">
          {[...(v.historico || [])]
            .sort((a, b) => b.em - a.em)
            .map((h) => (
              <div className="tl" key={h.id}>
                <span className={'tl-dot ' + (h.tipo === 'cancelada' ? 'bad' : h.tipo === 'criada' ? 'ok' : '')} />
                <div>
                  <div className="small strong">{(DESC_HIST[h.tipo] || (() => h.tipo))(h)}</div>
                  <div className="tiny muted">
                    {fmtDataHora(h.em)}
                    {h.motivo ? ` · ${h.motivo}` : ''}
                  </div>
                </div>
              </div>
            ))}
        </div>
      </section>

      {!v.cancelada && (
        <div>
          <Btn variante="ghost" icone="cancelar" onClick={() => setModal('cancelar')}>
            Cancelar venda
          </Btn>
        </div>
      )}

      {modal === 'cancelar' && <ModalCancelarVenda aberto venda={v} onFechar={() => setModal(null)} />}
      {modal === 'reativar' && <ModalReativarVenda aberto venda={v} onFechar={() => setModal(null)} />}
      {modal === 'editar' && <ModalEditarVenda aberto venda={v} onFechar={() => setModal(null)} />}
      <ModalWhats
        aberto={modal === 'whats'}
        onFechar={() => setModal(null)}
        titulo={`Comprovante para ${nomeCliente(v)}`}
        numero={cliente?.whatsapp || (soDigitos(v.clienteContato).length >= 10 ? v.clienteContato : '')}
        mensagem={mensagemVenda(v, dados.config)}
        aviso={!cliente?.whatsapp && !v.clienteContato ? 'Venda sem WhatsApp do cliente: digite o número ou abra o WhatsApp e escolha a conversa.' : null}
      />
    </div>
  )
}

// ---------- Página ----------

const PERIODOS_VENDA = [
  { valor: 'hoje', rotulo: 'Hoje' },
  { valor: 'mes', rotulo: 'Este mês' },
  { valor: 'mes-passado', rotulo: 'Mês passado' },
  { valor: 'tudo', rotulo: 'Tudo' },
]

function intervaloVendas(periodo) {
  if (periodo === 'hoje') {
    const h = hojeISO()
    return { de: h, ate: h }
  }
  return intervaloDe(periodo)
}

export default function VendaPresencial({ params, ir }) {
  const { dados } = useStore()
  const [periodo, setPeriodo] = useState(params?.vendaId ? 'tudo' : 'hoje')
  const [busca, setBusca] = useState('')
  const [sel, setSel] = useState(params?.vendaId || null)
  const [numeracao, setNumeracao] = useState(false)
  if (params?.novo) return <NovaVenda params={params} ir={ir} />

  const todas = Object.values(dados.vendas).sort((a, b) => n0(b.numero) - n0(a.numero))
  const hoje = hojeISO()
  const dia = resumoDoDia(todas, hoje)
  const mes = resumoPeriodo(todas, intervaloDe('mes'))
  const caixaHoje = Object.entries(dia.porMeio)
    .filter(([, x]) => Math.abs(x) > 0.004)
    .sort(([a], [b]) => ordemMeio(a) - ordemMeio(b))
  const intervalo = intervaloVendas(periodo)
  const termo = busca.trim()
  const numeroBuscado = termo.replace(/^v-?0*/i, '')
  const lista = todas
    .filter((v) => (!intervalo.de || v.data >= intervalo.de) && (!intervalo.ate || v.data <= intervalo.ate))
    .filter(
      (v) =>
        !termo ||
        contem(v.clienteNome, termo) ||
        contem(v.local, termo) ||
        codigoVenda(v).toLowerCase().includes(termo.toLowerCase()) ||
        (numeroBuscado && String(v.numero) === numeroBuscado) ||
        (v.itens || []).some((it) => contem(it.nome, termo)),
    )
  // nos primeiros dias do mês a contabilidade costuma pedir o mês que passou
  const periodoContabil = Number(hoje.slice(8, 10)) <= 10 ? 'mes-passado' : 'mes'

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <span className="label">Vendas</span>
          <h1>Venda presencial</h1>
          <p>Balcão, loja ou feira: o cliente paga na hora, a venda não vira pedido e já entra no financeiro e no relatório do mês para a contabilidade.</p>
        </div>
        <div className="actions">
          <Btn icone="planilha" onClick={() => ir('planilhas', { periodo: periodoContabil })}>
            Relatório do mês
          </Btn>
          <Btn icone="editar" onClick={() => setNumeracao(true)}>
            Numeração
          </Btn>
          <Btn variante="primary" icone="sacola" onClick={() => ir('vendas', { novo: true })}>
            Nova venda
          </Btn>
        </div>
      </div>

      <div className="stats">
        <div className="stat-card stat">
          <span className="label">Vendido hoje</span>
          <span className="v">{fmtBRL(dia.vendido)}</span>
          <span className="tiny muted">
            {plural(dia.vendas, 'venda', 'vendas')}
            {dia.estornado > 0 ? ` · já sem ${fmtBRL(dia.estornado)} devolvidos` : ''}
          </span>
        </div>
        <div className="stat-card stat">
          <span className="label">Vendido no mês</span>
          <span className="v">{fmtBRL(mes.liquido)}</span>
          <span className="tiny muted">
            {plural(mes.vendas, 'venda', 'vendas')}
            {mes.vendas ? ` · ticket médio ${fmtBRL(mes.bruto / mes.vendas)}` : ''}
            {mes.devolvido > 0 ? ` · já sem ${fmtBRL(mes.devolvido)} devolvidos` : ''}
          </span>
        </div>
        <div className="stat-card stat pdv-caixa">
          <span className="label">Caixa de hoje</span>
          {caixaHoje.length ? (
            caixaHoje.map(([meio, x]) => (
              <div className="row between small" key={meio}>
                <span>{curtoMeio(meio)}</span>
                <span className="num strong">{fmtBRL(x)}</span>
              </div>
            ))
          ) : (
            <span className="small muted">Nada recebido hoje.</span>
          )}
          {dia.estornado > 0 && <span className="tiny muted">já sem as devoluções de hoje</span>}
        </div>
      </div>

      {!todas.length ? (
        <Vazio titulo="Nenhuma venda presencial ainda" texto="Toque em Nova venda, escolha os produtos e a forma de pagamento. Em segundos a venda fica registrada, com comprovante para o cliente.">
          <Btn variante="primary" icone="sacola" onClick={() => ir('vendas', { novo: true })}>
            Fazer a primeira venda
          </Btn>
        </Vazio>
      ) : (
        <div className={'split' + (sel && dados.vendas[sel] ? ' tem-sel' : '')}>
          <div className="stack">
            <div className="chip-row" role="group" aria-label="Período">
              {PERIODOS_VENDA.map((p) => (
                <button key={p.valor} type="button" className="chip" aria-pressed={periodo === p.valor} onClick={() => setPeriodo(p.valor)}>
                  {p.rotulo}
                </button>
              ))}
            </div>
            <Busca valor={busca} onMuda={setBusca} placeholder="Cliente, produto, local ou número" />
            <div className="list">
              {lista.map((v) => {
                const st = situacaoVenda(v)
                const hora = horaVenda(v)
                return (
                  <button
                    type="button"
                    key={v.id}
                    className={'list-item' + (sel === v.id ? ' selected' : '')}
                    onClick={() => {
                      setSel(v.id)
                      if (window.innerWidth <= 1100) window.scrollTo(0, 0)
                    }}
                  >
                    <div className="grow stack-sm" style={{ gap: 3 }}>
                      <div className="row between">
                        <span className="strong">
                          {codigoVenda(v)} · {nomeCliente(v)}
                        </span>
                        {v.cancelada ? <Pill tipo={st.tipo}>{st.valor === 'engano' ? 'Cancelada' : 'Devolvida'}</Pill> : <span className="num strong">{fmtBRL(n0(v.total))}</span>}
                      </div>
                      <span className="small muted">{resumoItensVenda(v.itens)}</span>
                      <div className="row between tiny muted">
                        <span>
                          {fmtData(v.data)}
                          {hora ? ` · ${hora}` : ''}
                          {v.local ? ` · ${v.local}` : ''}
                        </span>
                        <span>
                          {resumoPagamentos(v.pagamentos, { curto: true })}
                          {v.notaFiscal?.emitida ? ' · NF' : ''}
                        </span>
                      </div>
                    </div>
                  </button>
                )
              })}
              {!lista.length && <p className="small muted">{termo ? 'Nada encontrado.' : periodo === 'hoje' ? 'Nenhuma venda hoje.' : 'Nenhuma venda neste período.'}</p>}
            </div>
          </div>
          <div>
            {sel && dados.vendas[sel] ? (
              <DetalheVenda key={sel} id={sel} ir={ir} onVoltar={() => setSel(null)} />
            ) : (
              <div className="empty">
                <h3>Abra uma venda</h3>
                <p>Veja itens e pagamento, compartilhe o comprovante, marque a nota fiscal ou cancele.</p>
              </div>
            )}
          </div>
        </div>
      )}
      {numeracao && <ModalNumeracao aberto onFechar={() => setNumeracao(false)} tipo="venda" />}
    </div>
  )
}
