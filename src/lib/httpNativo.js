// Conexão pela rede do próprio iPhone/iPad (plugin CapacitorHttp, que já vem no Capacitor): sem as travas de CORS do
// navegador e com tempo de espera longo (gerar uma imagem pode levar mais de 1 minuto).
// Mesmo formato do httpWeb de ia.js: { url, method, headers, json | campos, binario, tempo } → { status, tipo, dados }.
// Recebe o plugin por parâmetro para poder ser testado sem o aparelho (tests/ia.test.mjs).
export function criarHttpNativo(plugin) {
  return async function http({ url, method = 'GET', headers = {}, json, campos, binario = false, tempo = 300000 }) {
    // Só readTimeout: no iOS o tempo de espera usa connectTimeout se ele existir, e ele é curto demais para a geração.
    const opcoes = { url, method, headers: { ...headers }, readTimeout: tempo, responseType: binario ? 'blob' : 'text' }
    if (json !== undefined) {
      opcoes.headers['Content-Type'] = 'application/json'
      opcoes.data = JSON.stringify(json)
    } else if (campos) {
      // multipart: o lado nativo monta o corpo (arquivos em base64) e põe o boundary no Content-Type
      opcoes.headers['Content-Type'] = 'multipart/form-data'
      opcoes.dataType = 'formData'
      opcoes.data = campos.map((c) =>
        c.arquivo
          ? { key: c.nome, type: 'base64File', value: String(c.arquivo.base64).replace(/\s+/g, ''), fileName: c.arquivo.nome, contentType: c.arquivo.tipo }
          : { key: c.nome, type: 'string', value: String(c.valor) },
      )
    }
    let r
    try {
      r = await plugin.request(opcoes)
    } catch (e) {
      const detalhe = String((e && e.message) || e || '')
      throw Object.assign(new Error(detalhe || 'Falha de conexão'), {
        rede: /timed out|expirou|tempo limite|timeout/i.test(detalhe) ? 'tempo' : 'falha',
        detalhe,
      })
    }
    const cab = (r && r.headers) || {}
    return { status: r.status, tipo: String(cab['content-type'] || cab['Content-Type'] || ''), dados: r.data }
  }
}
