import { useEffect, useMemo, useRef, useState } from 'react'
import { useStore, useToast, useImagem } from '../store.jsx'
import { Btn, Busca, Check, Modal, SeletorArquivo, Texto, Aviso, Selecao, Miniatura, useConfirmar } from '../components/ui.jsx'
import Icon from '../components/Icon.jsx'
import { CENAS_IA } from '../lib/defaults.js'
import { PROMPT_PADRAO, conexaoSalva, gerarImagem, hostDe, montarPedido, textoDaCena } from '../lib/ia.js'
import { baixarArquivo, comprimirImagem, dataUrlParaBlob, lerArquivoComoDataURL, proporcaoDaImagem } from '../lib/files.js'
import { dentroDoClaude } from '../lib/storage.js'
import { contem, fmtDataHora, nomeArquivo } from '../lib/format.js'

const ESTILOS = [{ id: 'branco', rotulo: 'Fundo branco (padrão)' }, ...CENAS_IA.map((c) => ({ id: c.id, rotulo: c.rotulo }))]

const extensao = (dataUrl) => (/^data:image\/png/i.test(dataUrl) ? 'png' : /^data:image\/webp/i.test(dataUrl) ? 'webp' : 'jpg')

function ModalAssociar({ aberto, onFechar, imagemId, produtoInicial }) {
  const { dados, api } = useStore()
  const toast = useToast()
  const [busca, setBusca] = useState('')
  const [alvo, setAlvo] = useState(produtoInicial || null)
  const [ciente, setCiente] = useState(false)
  useEffect(() => {
    if (aberto) {
      setAlvo(produtoInicial || null)
      setCiente(false)
      setBusca('')
    }
  }, [aberto, produtoInicial])
  const produtos = Object.values(dados.produtos)
    .filter((p) => p.noCatalogo && (contem(p.nome, busca) || contem(p.sku, busca)))
    .sort((a, b) => a.nome.localeCompare(b.nome))
  const p = alvo ? dados.produtos[alvo] : null
  const usar = () => {
    if (!p) return
    const anterior = p.fotoId
    api.salvar('produtos', { ...p, fotoId: imagemId })
    if (anterior && anterior !== imagemId && dados.midias[anterior]?.origem !== 'ia') api.apagarImagem(anterior)
    toast(`Imagem usada em ${p.nome}`)
    onFechar()
  }
  return (
    <Modal
      aberto={aberto}
      onFechar={onFechar}
      titulo="Associar a um produto do catálogo"
      subtitulo="A imagem vira a foto do produto no catálogo e nos próximos orçamentos. Custo e preço não mudam."
      rodape={
        <>
          <Btn onClick={onFechar}>Cancelar</Btn>
          <Btn variante="primary" disabled={!p || (p.fotoId && !ciente)} onClick={usar}>
            Usar esta imagem
          </Btn>
        </>
      }
    >
      <Busca valor={busca} onMuda={setBusca} placeholder="Buscar produto" />
      <div className="list" style={{ maxHeight: 260, overflowY: 'auto' }}>
        {produtos.map((x) => (
          <button type="button" key={x.id} className={'list-item' + (alvo === x.id ? ' selected' : '')} onClick={() => setAlvo(x.id)}>
            <Miniatura id={x.fotoId} nome={x.nome} tamanho={36} />
            <div className="grow">
              <div className="strong small">{x.nome}</div>
              <div className="tiny muted">{x.fotoId ? 'Já tem foto' : 'Sem foto'}</div>
            </div>
          </button>
        ))}
        {!produtos.length && <p className="small muted">Nenhum produto no catálogo.</p>}
      </div>
      {p?.fotoId && (
        <Check marcado={ciente} onMuda={setCiente}>
          Entendo que a foto atual de “{p.nome}” será substituída.
        </Check>
      )}
    </Modal>
  )
}

function TileImagem({ m, onAssociar, onExcluir }) {
  const url = useImagem(m.id)
  const toast = useToast()
  return (
    <div className="img-tile">
      <div className="ph layers-bg">{url && <img src={url} alt={m.descricao || 'Imagem gerada'} />}</div>
      <div style={{ padding: 10 }} className="stack-sm">
        <span className="small strong" style={{ overflowWrap: 'anywhere' }}>
          {m.descricao || 'Produto'}
        </span>
        <span className="tiny muted">
          {m.cenaRotulo || 'Cena personalizada'} · {fmtDataHora(m.criadoEm)}
        </span>
        <div className="actions">
          <Btn
            tamanho="sm"
            icone="baixar"
            aria-label="Baixar"
            disabled={!url}
            onClick={async () => {
              const r = await baixarArquivo(`imagem-${nomeArquivo(m.descricao || 'produto')}.jpg`, dataUrlParaBlob(url)).catch((e) => toast(e.message, 'bad'))
              if (r === 'salvo') toast('Imagem pronta')
            }}
          />
          <Btn tamanho="sm" icone="link" onClick={() => onAssociar(m.id)}>
            Associar
          </Btn>
          <Btn tamanho="sm" variante="ghost" icone="lixo" aria-label="Excluir" onClick={() => onExcluir(m)} />
        </div>
      </div>
    </div>
  )
}

export default function ImagensIA({ params, ir }) {
  const { dados, api } = useStore()
  const toast = useToast()
  const confirmar = useConfirmar()
  const noClaude = dentroDoClaude()
  const con = conexaoSalva(dados.config)
  const padraoProprio = String(dados.config.ia?.prompt || '').trim()
  const padrao = padraoProprio || PROMPT_PADRAO
  const rotuloEstilo = (e) => (e.id === 'branco' ? (padraoProprio ? 'Meu padrão' : 'Fundo branco (padrão)') : e.rotulo)
  const [foto, setFoto] = useState(null)
  const [fotoProdutoId, setFotoProdutoId] = useState(params?.produtoId || '')
  const [nome, setNome] = useState(() => (params?.produtoId ? dados.produtos[params.produtoId]?.nome || '' : ''))
  const [estilo, setEstilo] = useState('branco')
  const [pedido, setPedido] = useState(padrao)
  const [gerando, setGerando] = useState(false)
  const [segundos, setSegundos] = useState(0)
  const [resultado, setResultado] = useState(null)
  const [erro, setErro] = useState(null)
  const [associar, setAssociar] = useState(null)
  const resultadoRef = useRef(null)
  const fotoDoProduto = useImagem(fotoProdutoId ? dados.produtos[fotoProdutoId]?.fotoId : null)
  const fotoBase = foto || fotoDoProduto

  // relógio enquanto gera (imagem em alta leva de 1 a 3 minutos)
  useEffect(() => {
    if (!gerando) return undefined
    setSegundos(0)
    const t = setInterval(() => setSegundos((s) => s + 1), 1000)
    return () => clearInterval(t)
  }, [gerando])

  const historico = useMemo(
    () => Object.values(dados.midias).filter((m) => m.origem === 'ia').sort((a, b) => (b.criadoEm || 0) - (a.criadoEm || 0)),
    [dados.midias],
  )
  const comFoto = Object.values(dados.produtos)
    .filter((p) => p.fotoId)
    .sort((a, b) => String(a.nome || '').localeCompare(String(b.nome || ''), 'pt-BR'))
  const textoDoEstilo = (id) => {
    const c = CENAS_IA.find((x) => x.id === id)
    return id === 'branco' || !c ? padrao : textoDaCena(c.cena)
  }
  const falta = !fotoBase ? 'Escolha a foto da peça.' : pedido.trim().length < 5 ? 'Escreva o pedido para a IA.' : !con.chave ? 'Cadastre a chave da IA em Configurações.' : ''
  const pronto = !falta && !noClaude

  const escolherEstilo = (id) => {
    setEstilo(id)
    setPedido(textoDoEstilo(id))
  }

  const salvarPadrao = () => {
    const t = pedido.trim()
    api.atualizarConfig((c) => ({ ...c, ia: { ...c.ia, prompt: t === PROMPT_PADRAO ? '' : t } }))
    setEstilo('branco')
    toast('Pedido salvo como padrão')
  }

  const escolherFoto = async (file) => {
    try {
      const bruto = await lerArquivoComoDataURL(file)
      const { dataUrl } = await comprimirImagem(bruto, { ladoMax: 1400, limite: 1800000 })
      setFoto(dataUrl)
      setFotoProdutoId('')
      setResultado(null)
    } catch (e) {
      toast(e.message || 'Não foi possível abrir a foto.', 'bad')
    }
  }

  const gerar = async () => {
    if (!pronto || gerando) return
    setErro(null)
    setGerando(true)
    try {
      const proporcao = await proporcaoDaImagem(fotoBase).catch(() => 1)
      const r = await gerarImagem({ conexao: con, prompt: montarPedido(pedido, nome), foto: fotoBase, proporcao })
      const { dataUrl } = await comprimirImagem(r.dataUrl, { ladoMax: 1600, limite: api.limiteImagem() })
      const personalizado = pedido.trim() !== textoDoEstilo(estilo).trim()
      const id = await api.salvarImagem(dataUrl, {
        origem: 'ia',
        descricao: nome.trim() || dados.produtos[fotoProdutoId]?.nome || 'Produto',
        cenaRotulo: personalizado ? 'Pedido personalizado' : estilo === 'branco' ? (padraoProprio ? 'Meu padrão' : 'Fundo branco') : ESTILOS.find((e) => e.id === estilo)?.rotulo,
        provedor: con.servico,
        servico: hostDe(con.baseUrl),
        modelo: con.modelo,
        produtoId: fotoProdutoId || params?.produtoId || null,
      })
      setResultado({ id, url: dataUrl, original: r.dataUrl })
      toast('Imagem pronta e salva em Minhas imagens')
      setTimeout(() => {
        if (window.innerWidth <= 1100) resultadoRef.current?.scrollIntoView({ block: 'start', behavior: 'smooth' })
      }, 80)
    } catch (e) {
      setErro({ texto: e.message || 'Não foi possível gerar a imagem.', detalhe: e.detalhe || '' })
    } finally {
      setGerando(false)
    }
  }

  const baixarResultado = async () => {
    const img = resultado.original || resultado.url
    const r = await baixarArquivo(`foto-${nomeArquivo(nome || 'produto')}.${extensao(img)}`, dataUrlParaBlob(img)).catch((e) => toast(e.message, 'bad'))
    if (r === 'salvo') toast('Imagem pronta')
  }

  const excluir = async (m) => {
    const usado = Object.values(dados.produtos).filter((p) => p.fotoId === m.id)
    const okk = await confirmar({
      titulo: 'Excluir esta imagem?',
      texto: usado.length ? `Ela é a foto de ${usado.map((p) => p.nome).join(', ')}. O produto fica sem foto.` : 'A imagem sai de Minhas imagens.',
      acao: 'Excluir',
      perigo: true,
    })
    if (!okk) return
    for (const p of usado) api.salvar('produtos', { ...p, fotoId: null })
    api.apagarImagem(m.id)
    if (resultado?.id === m.id) setResultado(null)
  }

  const abrirConfig = () => ir('conta', { secao: 'ia' })

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <span className="label">Imagens com IA</span>
          <h1>Foto de anúncio com IA</h1>
          <p>Mande a foto da peça: a IA devolve a mesma peça em fundo branco (ou em outra cena), pronta para o anúncio e o catálogo.</p>
        </div>
      </div>

      {noClaude ? (
        <Aviso tipo="warn">
          Dentro do Claude o app não consegue se conectar a serviços de IA, então a geração fica desligada aqui. No app do iPhone/iPad e na versão do seu domínio ela funciona com a sua chave. Minhas imagens e a troca de foto do catálogo funcionam normalmente.
        </Aviso>
      ) : con.chave ? (
        <div className="card ia-conexao">
          <Icon nome="ia" />
          <div className="grow small">
            <span className="strong">IA conectada:</span> {hostDe(con.baseUrl)} · <span className="num">{con.modelo}</span>
          </div>
          <Btn tamanho="sm" icone="ajustes" onClick={abrirConfig}>
            Trocar
          </Btn>
        </div>
      ) : (
        <Aviso tipo="warn">
          <div className="row between" style={{ gap: 8 }}>
            <span>Para gerar imagens, cadastre a chave da sua IA em Configurações.</span>
            <Btn tamanho="sm" variante="primary" icone="ajustes" onClick={abrirConfig}>
              Cadastrar chave
            </Btn>
          </div>
        </Aviso>
      )}

      <div className="split">
        <div className="stack">
          <section className="card stack">
            <div className="card-head" style={{ marginBottom: 0 }}>
              <div>
                <h3>1. Foto da peça</h3>
                <p>JPG, PNG ou WebP até 12 MB, com a peça inteira.</p>
              </div>
            </div>
            <details className="more">
              <summary>Como fotografar para um bom resultado</summary>
              <div className="more-body small">
                <ul style={{ margin: 0, paddingLeft: 18, display: 'grid', gap: 4 }}>
                  <li>Luz de janela, sem flash e sem sombra forte em cima da peça.</li>
                  <li>Fundo liso (cartolina branca ou cinza) e nada mais na foto.</li>
                  <li>Peça inteira no quadro, com um pouco de margem em volta.</li>
                  <li>Câmera na altura da peça, sem distorção de grande-angular.</li>
                  <li>Cores fiéis: confira se o filamento aparece como é ao vivo.</li>
                </ul>
              </div>
            </details>
            <div className="grid-2">
              <SeletorArquivo onArquivo={escolherFoto}>
                <Icon nome="subir" />
                <span className="strong small">{foto ? 'Trocar foto' : 'Enviar foto'}</span>
                <span className="tiny muted">Toque ou arraste aqui</span>
              </SeletorArquivo>
              <Selecao
                rotulo="Ou use a foto de um produto"
                valor={fotoProdutoId}
                vazio="Escolha um produto com foto"
                onMuda={(v) => {
                  setFotoProdutoId(v)
                  setFoto(null)
                  setResultado(null)
                  if (v && !nome.trim()) setNome(dados.produtos[v]?.nome || '')
                }}
                opcoes={comFoto.map((p) => ({ valor: p.id, rotulo: p.nome }))}
              />
            </div>
            {fotoBase && (
              <div className="row">
                <img src={fotoBase} alt="Foto escolhida" style={{ width: 96, height: 96, objectFit: 'cover', borderRadius: 8, border: '1px solid var(--line)' }} />
                <span className="small muted">Foto pronta para enviar.</span>
              </div>
            )}
          </section>

          <section className="card stack">
            <h3>2. Como a foto deve ficar</h3>
            <div className="chip-row" role="group" aria-label="Estilo da foto">
              {ESTILOS.map((e) => (
                <button key={e.id} type="button" className="chip" aria-pressed={estilo === e.id} onClick={() => escolherEstilo(e.id)}>
                  {rotuloEstilo(e)}
                </button>
              ))}
            </div>
            <Texto rotulo="Pedido para a IA" multilinha rows={8} valor={pedido} onMuda={setPedido} maxLength={2000} dica="Pode editar à vontade. As cenas acima trocam o texto." />
            {(pedido.trim() !== padrao.trim() || pedido.trim() !== PROMPT_PADRAO) && (
              <div className="row" style={{ gap: 16 }}>
                {pedido.trim() !== padrao.trim() && (
                  <button type="button" className="linklike small" onClick={salvarPadrao}>
                    Salvar como padrão
                  </button>
                )}
                {pedido.trim() !== PROMPT_PADRAO && (
                  <button
                    type="button"
                    className="linklike small muted"
                    onClick={() => {
                      setEstilo('branco')
                      setPedido(PROMPT_PADRAO)
                    }}
                  >
                    Voltar ao texto original
                  </button>
                )}
              </div>
            )}
            <Texto rotulo="Nome do produto (opcional)" valor={nome} onMuda={setNome} maxLength={120} placeholder="Ex.: polvo articulado roxo" dica="Ajuda a IA e dá nome à imagem em Minhas imagens." />
          </section>

          <div className="stack-sm">
            <Btn variante="primary" icone="ia" bloco disabled={!pronto || gerando} onClick={gerar}>
              {gerando ? `Gerando… ${Math.floor(segundos / 60)}:${String(segundos % 60).padStart(2, '0')}` : 'Gerar imagem'}
            </Btn>
            {gerando && <span className="small muted">Imagem em alta qualidade leva de 1 a 3 minutos. Deixe o app aberto e a tela ligada até terminar.</span>}
            {!noClaude && falta && <span className="small warn-text">{falta}</span>}
            {!noClaude && !falta && !gerando && (
              <span className="tiny muted">A foto e o pedido vão para {hostDe(con.baseUrl)} e o custo é cobrado na sua conta do serviço. A IA pode mudar detalhes: compare com a foto original antes de anunciar.</span>
            )}
            {erro && (
              <Aviso tipo="bad">
                <div className="stack-sm">
                  <span>{erro.texto}</span>
                  {erro.detalhe && <span className="tiny">Detalhe: {erro.detalhe}</span>}
                </div>
              </Aviso>
            )}
          </div>
        </div>

        <div className="sticky stack" ref={resultadoRef}>
          <section className="card stack">
            <h3>Antes e depois</h3>
            <div className="compare">
              <figure>
                <div className="ph layers-bg">{fotoBase ? <img src={fotoBase} alt="Foto original" /> : <div className="ph-centro tiny muted">Sem foto</div>}</div>
                <figcaption className="tiny muted">Foto original</figcaption>
              </figure>
              <figure>
                <div className="ph layers-bg">
                  {gerando ? (
                    <div className="ph-centro">
                      <div className="spin" />
                    </div>
                  ) : resultado ? (
                    <img src={resultado.original || resultado.url} alt="Imagem gerada" />
                  ) : (
                    <div className="ph-centro tiny muted">O resultado aparece aqui</div>
                  )}
                </div>
                <figcaption className="tiny muted">Com IA</figcaption>
              </figure>
            </div>
            {resultado && (
              <div className="actions">
                <Btn variante="primary" icone="link" onClick={() => setAssociar(resultado.id)}>
                  Associar a um produto
                </Btn>
                <Btn icone="baixar" onClick={baixarResultado}>
                  Baixar
                </Btn>
                <Btn variante="ghost" icone="reabrir" onClick={gerar} disabled={!pronto || gerando}>
                  Gerar outra versão
                </Btn>
              </div>
            )}
          </section>
        </div>
      </div>

      <section className="stack">
        <div className="row between">
          <h2>Minhas imagens</h2>
          <span className="small muted">{historico.length} imagem(ns)</span>
        </div>
        {historico.length ? (
          <div className="img-grid">
            {historico.map((m) => (
              <TileImagem key={m.id} m={m} onAssociar={setAssociar} onExcluir={excluir} />
            ))}
          </div>
        ) : (
          <p className="muted small">As imagens geradas ficam salvas aqui. Baixar ou associar ao catálogo não gera custo.</p>
        )}
      </section>

      <ModalAssociar aberto={!!associar} onFechar={() => setAssociar(null)} imagemId={associar} produtoInicial={params?.produtoId && dados.produtos[params.produtoId]?.noCatalogo ? params.produtoId : null} />
    </div>
  )
}
