# RAG 文件問答｜RAG Doc QA

## 中文說明

### 做了什麼
一個完整可用的 RAG（檢索增強生成）文件問答應用：上傳或貼上文件，系統自動切分片段、建立索引；提問後檢索最相關片段，生成**附引用來源**的回答，並可展開查看每個引用片段與相關度分數。

### 為什麼做
RAG 是 AI 應用工程師職缺最常點名的核心技能。這個作品把「切分 → 索引 → 檢索 → 生成 → 引用 → 無法回答時誠實說明」整條管線做成可直接體驗的產品，而不是只有 API 呼叫範例。

### 技術架構
- **前端**：React 19 + TypeScript + Vite，完整 loading / 錯誤 / 空狀態
- **切分**：320 字元滑動視窗、60 字元重疊，避免語意在邊界被切斷
- **檢索**：瀏覽器端 BM25（中英文分詞：英文詞 + 中文字與雙字組合），不需後端即可完整體驗
- **生成**：雙模式——未填 API Key 用本機萃取式回答；填入 OpenAI API Key（只存在使用者瀏覽器 localStorage）則用 LLM 依檢索片段生成並標引用，LLM 失敗自動降級回本機模式
- **隱私**：文件不離開瀏覽器（除非使用者自填 Key 呼叫 LLM）

### 功能
文件上傳（txt/md/json/csv，2MB 上限檢查）與貼上、文件庫管理、即時統計（文件/片段/字元）、問答、引用來源展開與相關度、對話匯出 Markdown、錯誤提示與降級策略。

### 啟動方式
```bash
npm install
npm run dev     # 開發
npm run build   # 建置
```

### 展示說明
內建兩份範例文件，開啟即可提問「網站開發起價多少？流程是什麼？」或「RAG 是什麼？評估指標有哪些？」，回答會附上可展開的引用片段。

---

## English

A complete, usable **RAG (Retrieval-Augmented Generation) document Q&A** app: upload or paste documents, they are chunked and indexed automatically; questions retrieve the most relevant chunks and produce answers **with cited sources** you can expand to inspect, including relevance scores.

**Why:** RAG is the most frequently requested skill in AI application engineering roles. This project implements the full pipeline — chunking → indexing → retrieval → generation → citation → honest "not found" handling — as a product you can actually use.

**Stack:** React 19 + TypeScript + Vite; sliding-window chunking (320 chars, 60 overlap); in-browser BM25 retrieval with CJK-aware tokenization; dual answer modes (local extractive, or LLM generation with your own OpenAI API key stored only in your browser, with automatic fallback). Documents never leave the browser unless you opt into LLM mode.

**Run:** `npm install && npm run dev`

Author: 胡安格 HUNAG（唱歌的人 × 做軟體的人）× 布丁・IG [@hunagsing](https://www.instagram.com/hunagsing/)
