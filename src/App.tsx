import { useMemo, useRef, useState } from 'react'

type Doc = { id: string; name: string; text: string }
type Chunk = { id: string; docId: string; docName: string; index: number; text: string; tokens: string[] }
type Hit = { chunk: Chunk; score: number }
type Msg = { role: 'user' | 'assistant'; text: string; hits?: Hit[]; mode?: string }

const SAMPLE: Doc[] = [
  { id: 's1', name: '產品手冊.md', text: '胡安格工作室提供網站開發、AI 工具與後台系統服務。網站專案起價新台幣一萬五千元，AI 工具與自動化起價一萬元，後台系統起價三萬元。專案流程分為需求訪談、原型確認、開發、驗收與上線五個階段。一般網站開發週期約二到四週，複雜系統約四到八週。付款方式為簽約三成、驗收七成。' },
  { id: 's2', name: 'AI應用筆記.md', text: 'RAG 是檢索增強生成，先把文件切成片段並建立索引，使用者提問時檢索最相關片段，再交給語言模型生成附引用的回答。好的 RAG 系統重視切分策略、檢索品質、引用可追溯與無法回答時誠實說明。評估指標包含檢索命中率、回答忠實度與延遲。' },
]

function tokenize(s: string): string[] {
  const lower = s.toLowerCase()
  const words = lower.match(/[a-z0-9]+/g) ?? []
  const cjk = lower.match(/[\u4e00-\u9fff]/g) ?? []
  const bigrams: string[] = []
  for (let i = 0; i < cjk.length - 1; i++) bigrams.push(cjk[i] + cjk[i + 1])
  return [...words, ...cjk, ...bigrams]
}

function chunkDoc(doc: Doc, size = 320, overlap = 60): Chunk[] {
  const clean = doc.text.replace(/\r/g, '').trim()
  const parts: string[] = []
  let i = 0
  while (i < clean.length) {
    parts.push(clean.slice(i, i + size))
    if (i + size >= clean.length) break
    i += size - overlap
  }
  return parts.filter(p => p.trim()).map((text, index) => ({
    id: `${doc.id}-${index}`, docId: doc.id, docName: doc.name, index, text: text.trim(), tokens: tokenize(text),
  }))
}

/** BM25 retrieval over in-browser chunks. */
function retrieve(chunks: Chunk[], query: string, topK = 4): Hit[] {
  const q = tokenize(query)
  if (!q.length || !chunks.length) return []
  const N = chunks.length
  const avgLen = chunks.reduce((a, c) => a + c.tokens.length, 0) / N || 1
  const df = new Map<string, number>()
  for (const c of chunks) for (const t of new Set(c.tokens)) df.set(t, (df.get(t) ?? 0) + 1)
  const k1 = 1.5, b = 0.75
  return chunks.map(chunk => {
    const tf = new Map<string, number>()
    for (const t of chunk.tokens) tf.set(t, (tf.get(t) ?? 0) + 1)
    let score = 0
    for (const t of q) {
      const f = tf.get(t) ?? 0
      if (!f) continue
      const idf = Math.log(1 + (N - (df.get(t) ?? 0) + 0.5) / ((df.get(t) ?? 0) + 0.5))
      score += idf * (f * (k1 + 1)) / (f + k1 * (1 - b + b * chunk.tokens.length / avgLen))
    }
    return { chunk, score }
  }).filter(h => h.score > 0).sort((a, b2) => b2.score - a.score).slice(0, topK)
}

function extractiveAnswer(query: string, hits: Hit[]): { text: string; hits: Hit[] } {
  const noAnswer = '我在目前文件裡找不到相關內容，無法根據文件回答。請換個問法，或先加入包含答案的文件。'
  if (!hits.length) return { text: noAnswer, hits: [] }
  const sentences = hits.flatMap(h => h.chunk.text.split(/(?<=[。！？.!?])\s*/).map(s => ({ s: s.trim(), h })))
    .filter(x => x.s.length > 4)
  const q = new Set(tokenize(query))
  const ranked = sentences.map(x => ({ ...x, rel: tokenize(x.s).filter(t => q.has(t)).length }))
    .filter(x => x.rel > 0).sort((a, b) => b.rel - a.rel || b.h.score - a.h.score)
  const seen = new Set<string>()
  const selected = ranked.filter(x => {
    if (seen.has(x.s)) return false
    seen.add(x.s)
    return true
  }).slice(0, 3)
  if (!selected.length) return { text: noAnswer, hits: [] }
  const sources: Hit[] = []
  const lines = selected.map(x => {
    let index = sources.findIndex(h => h.chunk.id === x.h.chunk.id)
    if (index < 0) { sources.push(x.h); index = sources.length - 1 }
    return `${x.s} [${index + 1}]`
  })
  return { text: lines.join(' '), hits: sources }
}

export default function App() {
  const [docs, setDocs] = useState<Doc[]>(SAMPLE)
  const [pasteName, setPasteName] = useState('')
  const [pasteText, setPasteText] = useState('')
  const [question, setQuestion] = useState('網站開發起價多少？流程是什麼？')
  const [msgs, setMsgs] = useState<Msg[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [apiKey, setApiKey] = useState(() => localStorage.getItem('rag-api-key') ?? '')
  const [model, setModel] = useState('gpt-4o-mini')
  const fileRef = useRef<HTMLInputElement>(null)

  const chunks = useMemo(() => docs.flatMap(d => chunkDoc(d)), [docs])
  const stats = useMemo(() => ({
    docs: docs.length, chunks: chunks.length,
    chars: docs.reduce((a, d) => a + d.text.length, 0),
  }), [docs, chunks])

  async function onFiles(files: FileList | null) {
    if (!files) return
    setError('')
    try {
      const added: Doc[] = []
      for (const f of Array.from(files)) {
        if (f.size > 2_000_000) throw new Error(`《${f.name}》超過 2MB，請拆小再上傳。`)
        added.push({ id: crypto.randomUUID(), name: f.name, text: await f.text() })
      }
      setDocs(d => [...d, ...added])
    } catch (e) { setError(e instanceof Error ? e.message : '讀取檔案失敗') }
  }

  function addPaste() {
    if (!pasteText.trim()) { setError('請先貼上文件內容。'); return }
    setDocs(d => [...d, { id: crypto.randomUUID(), name: pasteName.trim() || '未命名文件', text: pasteText }])
    setPasteName(''); setPasteText(''); setError('')
  }

  async function ask() {
    const q = question.trim()
    if (!q || busy) return
    if (!docs.length) { setError('目前沒有文件，請先上傳或貼上文件。'); return }
    setBusy(true); setError('')
    setMsgs(m => [...m, { role: 'user', text: q }])
    const hits = retrieve(chunks, q)
    try {
      let answer: string, mode: string, displayHits = hits
      if (apiKey.trim()) {
        localStorage.setItem('rag-api-key', apiKey.trim())
        const context = hits.map((h, i) => `[${i + 1}] 《${h.chunk.docName}》片段 ${h.chunk.index + 1}\n${h.chunk.text}`).join('\n\n')
        const res = await fetch('https://api.openai.com/v1/chat/completions', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey.trim()}` },
          body: JSON.stringify({ model, messages: [
            { role: 'system', content: '你是文件問答助理。只能根據提供的片段回答，附上 [編號] 引用；片段沒有答案就誠實說找不到。用繁體中文。' },
            { role: 'user', content: `片段：\n${context || '（無相關片段）'}\n\n問題：${q}` },
          ] }),
        })
        if (!res.ok) throw new Error(`LLM API 回應 ${res.status}，請確認 API Key 與模型名稱。`)
        const data = await res.json()
        answer = data.choices?.[0]?.message?.content ?? '模型沒有回傳內容。'
        mode = `LLM 生成（${model}）＋ BM25 檢索`
      } else {
        await new Promise(r => setTimeout(r, 350))
        const result = extractiveAnswer(q, hits)
        answer = result.text
        displayHits = result.hits
        mode = '本機萃取式回答（未填 API Key）＋ BM25 檢索'
      }
      setMsgs(m => [...m, { role: 'assistant', text: answer, hits: displayHits, mode }])
    } catch (e) {
      setError(e instanceof Error ? e.message : '回答失敗，請稍後再試。')
      const result = extractiveAnswer(q, hits)
      setMsgs(m => [...m, { role: 'assistant', text: result.text, hits: result.hits, mode: 'LLM 失敗，改用本機萃取式回答' }])
    } finally { setBusy(false) }
  }

  function exportChat() {
    const md = msgs.map(m => `## ${m.role === 'user' ? '問題' : '回答'}\n${m.text}`).join('\n\n')
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob([md], { type: 'text/markdown' }))
    a.download = 'rag-qa-export.md'; a.click(); URL.revokeObjectURL(a.href)
  }

  return (
    <div className="wrap">
      <header>
        <h1>📚 RAG 文件問答</h1>
        <p>上傳文件 → 自動切分索引 → 提問檢索 → 附引用回答。沒填 API Key 也能用本機萃取模式完整體驗。</p>
        <div className="stats"><span>文件 {stats.docs}</span><span>片段 {stats.chunks}</span><span>字元 {stats.chars.toLocaleString()}</span></div>
      </header>
      {error && <div className="error" role="alert">{error}</div>}
      <main>
        <section className="card">
          <h2>文件庫</h2>
          {docs.length === 0 && <p className="empty">目前沒有文件。點下方上傳 .txt / .md，或貼上內容開始。</p>}
          <ul className="docs">
            {docs.map(d => (
              <li key={d.id}><span>{d.name}<small>{d.text.length.toLocaleString()} 字元</small></span>
                <button onClick={() => setDocs(x => x.filter(y => y.id !== d.id))}>移除</button></li>
            ))}
          </ul>
          <input ref={fileRef} type="file" accept=".txt,.md,.json,.csv" multiple hidden onChange={e => onFiles(e.target.files)} />
          <button className="primary" onClick={() => fileRef.current?.click()}>上傳文件（txt / md）</button>
          <input placeholder="貼上文件名稱（選填）" value={pasteName} onChange={e => setPasteName(e.target.value)} />
          <textarea placeholder="或直接貼上文件內容…" rows={5} value={pasteText} onChange={e => setPasteText(e.target.value)} />
          <button onClick={addPaste}>加入文件庫</button>
          <details>
            <summary>LLM 設定（選填）</summary>
            <input type="password" placeholder="OpenAI API Key（只存在你的瀏覽器）" value={apiKey} onChange={e => setApiKey(e.target.value)} />
            <input placeholder="模型名稱" value={model} onChange={e => setModel(e.target.value)} />
            <p className="hint">填了就用 LLM 根據檢索片段生成回答；不填則用本機萃取式回答。</p>
          </details>
        </section>
        <section className="card chat">
          <h2>問答</h2>
          <div className="msgs">
            {msgs.length === 0 && <p className="empty">還沒有對話。試試問：「RAG 是什麼？評估指標有哪些？」</p>}
            {msgs.map((m, i) => (
              <div key={i} className={`msg ${m.role}`}>
                <b>{m.role === 'user' ? '你' : '助理'}</b>
                <p>{m.text}</p>
                {m.mode && <small className="mode">{m.mode}</small>}
                {m.hits && m.hits.length > 0 && (
                  <div className="hits"><b>引用來源</b>
                    {m.hits.map((h, j) => (
                      <details key={j}><summary>[{j + 1}] 《{h.chunk.docName}》片段 {h.chunk.index + 1}・相關度 {h.score.toFixed(2)}</summary>
                        <p>{h.chunk.text}</p></details>
                    ))}
                  </div>
                )}
              </div>
            ))}
            {busy && <p className="empty">檢索與生成中…</p>}
          </div>
          <div className="ask">
            <input value={question} onChange={e => setQuestion(e.target.value)} onKeyDown={e => e.key === 'Enter' && ask()} placeholder="輸入問題…" />
            <button className="primary" disabled={busy} onClick={ask}>{busy ? '處理中' : '提問'}</button>
          </div>
          {msgs.length > 0 && <button onClick={exportChat}>匯出對話 Markdown</button>}
        </section>
      </main>
      <footer>胡安格 HUNAG × 布丁製作・BM25 檢索＋可選 LLM 生成・文件只留在你的瀏覽器</footer>
    </div>
  )
}
