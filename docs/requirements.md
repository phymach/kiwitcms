# Kiwi TCMS 前端改為 TypeScript + Angular：需求規格

> 狀態：r2，Q1–Q3 已由使用者確認，目前進行**階段 1**
> 原始需求：「幫我把 kiwitcms 的前端改成 typescript angular 架構」
> 對應設計：`docs/design.md`（涵蓋階段 1）

## 1. 背景與目標

### 1.1 現況
- 前端由 Django 模板在伺服器端產生 HTML（`tcms/` 下約 45 個模板），加上約 5,400 行 jQuery（不含產生檔 `bundle.js`）。
- UI 套件：PatternFly 3.59、Bootstrap 3、DataTables、SimpleMDE、typeahead.js，以 webpack 打包。
- 查詢與明細頁多以 `/json-rpc/` 取資料；新增、編輯、複製頁則主要由 Django Form 以 POST 處理。
- `/admin/` 使用 Django admin + grappelli；登入包含本地帳密與 Keycloak SSO（`docs/sso-keycloak-spec.md`）。

### 1.2 目標
1. 以 TypeScript + Angular 取代全部 Django 頁面與 jQuery（含帳號頁與管理後台），功能與現況對等，外觀重新設計。
2. Django 繼續提供 API、權限與 session。
3. 既有網址、外部 API 用戶端與 SSO 不受影響。

### 1.3 已確認的決定
| 編號 | 決定 |
|---|---|
| Q1 | 帳號頁與 `/admin/` 都改為 Angular |
| Q2 | 分階段替換，新舊頁面並存，每階段都可上線 |
| Q3 | 外觀重新設計 |
| Q4（預設） | 保留所有既有語言，驗收只看繁中與英文 |
| Q5（預設） | 後端 API 只增不改 |
| Q6（預設） | 支援外掛，外掛頁面維持 Django 模板 |

### 1.4 階段
| 階段 | 內容 | FR |
|---|---|---|
| **1（本次）** | 基礎架構、新版面、測試計畫 | FR-1 ~ FR-6、FR-8、FR-13（計畫頁用到者）、FR-16 ~ FR-19 |
| 2 | 測試案例 | FR-9 |
| 3 | 測試執行與 Environment | FR-10 |
| 4 | 缺陷、Telemetry、Dashboard | FR-7、FR-11、FR-12 |
| 5 | 帳號頁、init-db 與錯誤頁 | FR-14 |
| 6 | 管理後台 | FR-15 |

未輪到的頁面維持 Django 原貌，並可與 Angular 頁面互相連結。

## 2. 使用者故事
- US-1：身為測試人員，我可以在新前端建立、搜尋、檢視、編輯、複製測試計畫、案例與執行。
- US-2：身為測試人員，我可以在測試執行頁更新結果、留言、附加檔案與連結缺陷。
- US-3：身為主管，我可以檢視 Dashboard 與所有 Telemetry 圖表。
- US-4：身為使用者，我原有的書籤與信件中的連結仍然有效。
- US-5：身為管理員，權限設定在新前端的效果與現在相同。
- US-6：身為開發者，我有本機開發、lint、測試與建置前端的指令。

## 3. 功能需求

### 基礎
- **FR-1 技術架構**：涵蓋頁面以 Angular 元件與 TypeScript（strict）實作，不使用 jQuery。
- **FR-2 網址相容**：涵蓋頁面沿用既有路徑（含結尾斜線）與 query string；直接開啟、重新整理、上一頁與下一頁皆正常。
- **FR-3 登入與權限**：未登入者導向登入頁，登入後回到原頁。伺服器端全域與物件層級權限照舊；無權限的操作不顯示。
- **FR-4 版面與導覽**：重新設計的版面，包含主選單、說明、語言、使用者選單、伺服器時間與系統訊息；遵守 `KIWI_DISABLE_BUGTRACKER`、外掛選單與 `nonav`。
- **FR-5 錯誤處理**：API 失敗、session 過期、403、404 與 500 皆有明確提示，不出現空白頁或無聲失敗。
- **FR-6 多語系**：沿用 `tcms/locale/` 的翻譯與現有語言選擇方式。

### 頁面
- **FR-7 Dashboard**：`/`
- **FR-8 測試計畫**：`/plan/`
  - FR-8.1 搜尋：全部既有條件、網址帶入條件、父子計畫展開與「部分子計畫未符合」提示、勾選多筆複製、匯出。
  - FR-8.2 新增與編輯：全部既有欄位與通知設定、欄位錯誤、就地新增 Product 與 Version。
  - FR-8.3 明細資訊：Markdown 內容、基本資訊、計畫樹、進行中的測試執行、標籤、附件，以及編輯、複製、歷史、權限、刪除入口。
  - FR-8.4 明細案例清單：篩選、排序、拖曳排序、快速與進階加入、展開內容與留言、單筆及批次操作（狀態、優先級、預設測試者、審查者、複製、移除、建立執行）。
  - FR-8.5 複製：單筆、多筆與 Deep clone；失敗的列顯示錯誤，可只重試失敗者。
- **FR-9 測試案例**：`/case/`、`/cases/`
- **FR-10 測試執行**：`/runs/`
- **FR-11 缺陷**：`/bugs/`
- **FR-12 Telemetry**：五個頁面
- **FR-13 共用元件**：Markdown 編輯與預覽、表格（排序、分頁、欄位顯示、CSV／Excel／PDF／列印）、標籤、附件、自動完成。
- **FR-14 帳號頁**：登入、註冊、忘記與重設密碼；保留 SSO、CAPTCHA 與相關設定的行為。
- **FR-15 管理後台**：`/admin/` 現有全部功能。

### 後端與交付
- **FR-16 API 擴充**：可新增 API，但既有 JSON-RPC 與 XML-RPC 的參數、回傳與權限不得改變。
- **FR-17 建置與部署**：`docker build` 一併建置 Angular，仍為單一映像檔；Python 套件與 `tests/check-build` 仍可通過。
- **FR-18 外掛相容**：未改寫的外掛頁面仍可開啟，`base.html` 及其資源保留。
- **FR-19 移除舊碼**：每階段驗收通過後，移除該階段不再使用的模板與 jQuery 程式碼（FR-18 所需者除外）。

## 4. 非功能需求
- **NFR-1 安全**：不放寬 CSP、cookie 與 CSRF 設定；使用者輸入與 Markdown 不得造成 XSS；不從外部 CDN 載入新資源。
- **NFR-2 效能**：各功能區 lazy loading；初始 JavaScript 不超過 1 MB（未壓縮，編輯器與匯出套件須延遲載入）。
- **NFR-3 相容性**：最新兩版 Chrome、Edge、Firefox。
- **NFR-4 可維護性**：ESLint 無錯誤，並納入現有 CI。

## 5. 階段 1 驗收標準
| 編號 | 條件 | 對應 |
|---|---|---|
| AC-1 | Angular production build、lint、單元測試無錯誤，`tsconfig` 為 strict，計畫頁不載入 jQuery | FR-1、NFR-4 |
| AC-2 | `/plan/search/`、`/plan/new/`、`/plan/<id>/`、`/plan/<id>/<slug>`、`/plan/<id>/edit/`、`/plan/<id>/clone/`（含 `?p=`、`?tree=1`）直接開啟與重新整理都正確；站內切換後網址保留結尾斜線；上一頁、下一頁正常 | FR-2 |
| AC-3 | 未登入開啟 `/plan/<id>/` 導向登入，登入後回到該頁 | FR-3 |
| AC-4 | 只有檢視權限者看不到新增、編輯、刪除、排序與標籤操作；直接呼叫新 API 得 403；只有物件層級檢視權限者可開啟該計畫 | FR-3 |
| AC-5 | 停用缺陷追蹤時選單無缺陷項目；`?nonav=1` 不顯示導覽；從計畫頁可連到舊頁並返回 | FR-4 |
| AC-6 | session 過期時導向登入；物件不存在回 404 並顯示提示；RPC 錯誤有提示 | FR-5 |
| AC-7 | 瀏覽器語言為 zh-TW 與 en 時，選單與計畫頁文字使用對應語言 | FR-6 |
| AC-8 | 搜尋：每個條件正確；網址參數會帶入；子計畫可展開，部分不符合時有提示；可勾選多筆複製 | FR-8.1 |
| AC-9 | 新增、編輯：全部欄位與五個通知設定可儲存並讀回（含 `is_active` 關閉）；必填與網址格式錯誤顯示在欄位旁；就地新增的 Product、Version 可選用 | FR-8.2 |
| AC-10 | 明細資訊、計畫樹、標籤增刪、附件上傳下載刪除皆正常，各入口連結正確 | FR-8.3 |
| AC-11 | 案例清單 FR-8.4 各操作正常；拖曳排序重新整理後保留；未確認案例不可建立執行 | FR-8.4 |
| AC-12 | 單筆、多筆、Deep clone 結果正確，Deep clone 保留父子關係；單列失敗可重試且不重複建立已成功者 | FR-8.5 |
| AC-13 | CSV、Excel、PDF、列印與欄位顯示可用 | FR-13 |
| AC-14 | 名稱含 `<b>&"'` 時原樣顯示與儲存，編輯儲存後不變；含 `<script>`、`onerror` 的 Markdown 不會執行（含編輯器預覽） | NFR-1 |
| AC-15 | 既有 RPC 測試不需修改即通過；其他既有測試只有檢查計畫頁 HTML 者可調整 | FR-16 |
| AC-16 | `docker build -t kiwitcms:local .` 成功，啟動後計畫頁 console 無 CSP 或 JavaScript 錯誤 | FR-17、NFR-1 |
| AC-17 | 繼承 `base.html` 的測試外掛頁面與其他未改寫頁面正常 | FR-18 |
| AC-18 | 初始 JavaScript 符合上限 | NFR-2 |
| AC-19 | 計畫頁舊模板與舊 JS 已移除，webpack 仍可建置，其他頁面不受影響 | FR-19 |

階段 2–6 的驗收標準於各階段開始時補上。

## 6. 範圍外
- 更換後端框架、資料庫 schema 或權限模型
- 新增現況沒有的業務功能
- 手機 App、離線模式、深色主題
- 改寫第三方外掛的頁面與 Email 內容模板
