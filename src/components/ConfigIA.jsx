import { useState } from 'react'
import { useStore, useToast } from '../store.jsx'
import { Aviso, Btn, Field, Seg, Selecao, Texto } from './ui.jsx'
import Icon from './Icon.jsx'
import { METODOS, QUALIDADES, SERVICOS, conexaoSalva, gravarChave, hostDe, lerChave, limparChave, modeloDeImagem, normalizarBase, servicoDe, testarConexao } from '../lib/ia.js'
import { dentroDoClaude } from '../lib/storage.js'
import { plural } from '../lib/format.js'

// iPhone/iPad: sem letra maiúscula automática nem corretor (estragam chave, endereço e nome do modelo)
const SEM_CORRECAO = { autoComplete: 'off', autoCapitalize: 'off', autoCorrect: 'off', spellCheck: false }

function formDe(ia, servico) {
  const gem = servico === 'gemini'
  return {
    baseUrl: String((gem ? ia.baseUrlGemini : ia.baseUrlOpenai) || ''),
    chave: lerChave(servico),
    modelo: String((gem ? ia.modeloGemini : ia.modeloOpenai) || servicoDe(servico).modelo).replace(/^models\//, ''),
  }
}

/** Configurações → Imagens com IA: serviço, endereço (Base URL), chave e modelo. */
export default function ConfigIA() {
  const { dados, api } = useStore()
  const toast = useToast()
  const noClaude = dentroDoClaude()
  const ia = dados.config.ia || {}
  const [inicial] = useState(() => conexaoSalva(dados.config))
  const [servico, setServico] = useState(inicial.servico)
  const [form, setForm] = useState(() => formDe(ia, inicial.servico))
  const [metodo, setMetodo] = useState(inicial.metodo)
  const [qualidade, setQualidade] = useState(inicial.qualidade)
  const [verChave, setVerChave] = useState(false)
  const [testando, setTestando] = useState(false)
  const [teste, setTeste] = useState(null)
  const [todos, setTodos] = useState(false)
  const s = servicoDe(servico)
  const efetiva = normalizarBase(form.baseUrl, servico)
  const oficial = efetiva === s.baseUrl
  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }))

  const trocarServico = (v) => {
    setServico(v)
    setForm(formDe(ia, v))
    setTeste(null)
    setTodos(false)
  }

  const salvar = (mudar = {}) => {
    const f = { ...form, ...mudar }
    const baseUrl = f.baseUrl.trim().replace(/\/+$/, '')
    const chave = limparChave(f.chave)
    const modelo = f.modelo.trim().replace(/^models\//, '') || s.modelo
    gravarChave(servico, chave)
    api.atualizarConfig((c) => ({
      ...c,
      ia: {
        ...c.ia,
        versao: 2,
        provedor: servico,
        qualidade,
        ...(servico === 'gemini' ? { baseUrlGemini: baseUrl, modeloGemini: modelo } : { baseUrlOpenai: baseUrl, modeloOpenai: modelo, metodoOpenai: metodo }),
      },
    }))
    setForm({ baseUrl, chave, modelo })
    return { servico, baseUrl, chave, modelo, metodo, qualidade }
  }

  const salvarETestar = async () => {
    const con = salvar()
    setTodos(false)
    if (!con.chave) {
      setTeste({ ok: false, texto: 'Salvo. Falta colar a chave da API.' })
      return
    }
    if (noClaude) {
      setTeste({ ok: true, texto: 'Salvo. Dentro do Claude não dá para testar a conexão.' })
      return
    }
    setTestando(true)
    setTeste(null)
    try {
      const r = await testarConexao({ conexao: con })
      setTeste({ ok: true, ...r })
      toast('Conexão salva e testada')
    } catch (e) {
      setTeste({ ok: false, texto: e.message || 'Não foi possível testar a conexão.' })
    } finally {
      setTestando(false)
    }
  }

  const usarModelo = (id) => {
    salvar({ modelo: id })
    toast(`Modelo escolhido: ${id}`)
  }

  const apagarChave = () => {
    gravarChave(servico, '')
    set('chave', '')
    setTeste(null)
    toast('Chave apagada deste aparelho')
  }

  const temLista = !!(teste && teste.ok && Array.isArray(teste.modelos))
  const lista = temLista ? (todos || !teste.imagem.length ? teste.modelos : teste.imagem) : []

  return (
    <div className="stack">
      {noClaude && (
        <Aviso tipo="warn">Dentro do Claude o app não se conecta a serviços externos, então a geração fica desligada aqui. Use o app do iPhone/iPad ou a versão do seu domínio.</Aviso>
      )}
      <Field rotulo="Serviço">
        <Seg valor={servico} onMuda={trocarServico} rotulo="Serviço de IA" className="seg-solto" opcoes={SERVICOS.map((x) => ({ valor: x.valor, rotulo: x.rotulo }))} />
      </Field>
      <Texto
        rotulo="Endereço da API (Base URL)"
        valor={form.baseUrl}
        onMuda={(v) => set('baseUrl', v)}
        type="url"
        inputMode="url"
        placeholder={s.baseUrl}
        {...SEM_CORRECAO}
        dica={
          !form.baseUrl.trim()
            ? 'Vazio usa o endereço oficial. Chave comprada em loja: cole aqui o endereço (Base URL) que a loja passou.'
            : efetiva !== form.baseUrl.trim().replace(/\/+$/, '')
              ? `Vai usar: ${efetiva}`
              : 'Endereço do serviço. Vazio volta ao endereço oficial.'
        }
      />
      <Field rotulo="Chave da API" htmlFor="ia-chave" dica="Fica guardada só neste aparelho e não vai no backup.">
        <div className="campo-chave">
          <input id="ia-chave" className="input" type={verChave ? 'text' : 'password'} value={form.chave} onChange={(e) => set('chave', e.target.value)} placeholder={s.exemploChave} {...SEM_CORRECAO} />
          <Btn tamanho="sm" onClick={() => setVerChave((v) => !v)} aria-pressed={verChave}>
            {verChave ? 'Ocultar' : 'Mostrar'}
          </Btn>
        </div>
      </Field>
      <Texto rotulo="Modelo" valor={form.modelo} onMuda={(v) => set('modelo', v)} placeholder={s.modelo} {...SEM_CORRECAO} dica="Precisa ser um modelo que gera imagem. “Salvar e testar” mostra os modelos da sua chave." />
      {servico === 'openai' && (
        <details className="more">
          <summary>Avançado</summary>
          <div className="more-body">
            <div className="grid-2">
              <Selecao rotulo="Como pedir a imagem" valor={metodo} onMuda={setMetodo} opcoes={METODOS} dica="O automático escolhe pelo nome do modelo e tenta outro jeito se o serviço recusar." />
              <Selecao rotulo="Qualidade (modelos gpt-image)" valor={qualidade} onMuda={setQualidade} opcoes={QUALIDADES} dica="Alta custa mais por imagem." />
            </div>
          </div>
        </details>
      )}
      <div className="actions">
        <Btn variante="primary" icone="check" onClick={salvarETestar} disabled={testando}>
          {testando ? 'Testando…' : 'Salvar e testar'}
        </Btn>
        {!!form.chave && (
          <Btn variante="ghost" icone="lixo" onClick={apagarChave}>
            Apagar chave
          </Btn>
        )}
        {oficial && (
          <a className="small" href={s.ondePegar} target="_blank" rel="noopener noreferrer">
            Onde pego a chave? <Icon nome="externo" tamanho={13} />
          </a>
        )}
      </div>

      {teste && !teste.ok && <Aviso tipo="bad">{teste.texto}</Aviso>}
      {teste && teste.ok && !temLista && <Aviso tipo="ok">{teste.texto}</Aviso>}
      {temLista && (
        <div className="stack-sm">
          <Aviso tipo="ok">
            Conectado a {hostDe(efetiva)}: a chave funciona ({plural(teste.modelos.length, 'modelo', 'modelos')}).
          </Aviso>
          {teste.permissaoImagem === 'bloqueada' && (
            <Aviso tipo="bad">
              Imagem bloqueada no seu pacote: a loja não liberou geração de imagem para esta chave, então os pedidos de imagem vão ser recusados. Peça à loja para liberar imagens no seu pacote (ou trocar por um pacote com imagem) e toque em “Salvar e testar” de novo.
            </Aviso>
          )}
          {teste.permissaoImagem === 'sem-modelo' && (
            <Aviso tipo="warn">O modelo de imagem “{teste.modeloSondado}” aparece na lista, mas o serviço disse que ele não está disponível para a sua chave.</Aviso>
          )}
          {teste.permissaoImagem === 'verificar' && (
            <Aviso tipo="warn">A OpenAI pede para verificar a sua organização antes de gerar imagens: platform.openai.com → Settings → Organization → General → “Verify Organization”.</Aviso>
          )}
          {teste.imagem.length > 0 && !modeloDeImagem(form.modelo) && teste.permissaoImagem !== 'bloqueada' && (
            <Aviso tipo="warn">O modelo “{form.modelo}” é de texto, e algumas lojas não deixam modelo de texto gerar imagem. Para as fotos, toque num modelo de imagem abaixo.</Aviso>
          )}
          {!teste.imagem.length && (
            <Aviso tipo="warn">Nenhum modelo de imagem na lista desta chave. Para gerar imagem, o serviço precisa liberar um modelo de imagem (ex.: gpt-image-1). Dá para tocar num modelo da lista e testar.</Aviso>
          )}
          {!!teste.modelos.length && !teste.modelos.includes(form.modelo) && (
            <Aviso tipo="warn">O modelo “{form.modelo}” não está na lista desta chave. Toque num modelo abaixo para usar.</Aviso>
          )}
          {lista.length > 0 && (
            <>
              <span className="small strong">{todos || !teste.imagem.length ? 'Modelos da sua chave' : 'Modelos de imagem da sua chave'} (toque para usar):</span>
              <div className="chip-row lista-modelos">
                {lista.map((id) => (
                  <button key={id} type="button" className="chip" aria-pressed={form.modelo === id} onClick={() => usarModelo(id)}>
                    {id}
                  </button>
                ))}
              </div>
            </>
          )}
          {teste.imagem.length > 0 && teste.modelos.length > teste.imagem.length && (
            <button type="button" className="linklike small" style={{ alignSelf: 'flex-start' }} onClick={() => setTodos((v) => !v)}>
              {todos ? 'Mostrar só os de imagem' : `Ver todos os modelos (${teste.modelos.length})`}
            </button>
          )}
          <p className="tiny muted">O teste é grátis: confere a chave, a lista de modelos e, quando o serviço informa, se a imagem está liberada no seu pacote. Nada é gerado nem cobrado.</p>
        </div>
      )}
      <p className="tiny muted">O custo de cada imagem é cobrado na sua conta do serviço.</p>
    </div>
  )
}
