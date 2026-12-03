# LogiTrack 香港物流管理系統

COMP3500SEF Group 1 課堂版。介面為英文，物流時間使用香港時間（HKT）。課堂示範請使用虛構的姓名、地址及聯絡資料。

## 本機啟動 Shared Server

1. 解壓 ZIP，於終端機進入 `LogiTrack`。需要 Node.js 22.13 或以上。
2. 執行以下指令，再開啟 <http://localhost:3000>。

   ```sh
   npm ci
   npm test
   npm start
   ```

3. 在 **Account** 選擇帳戶，輸入終端機列出的隨機密碼，按 **Sign in**。分別用一般視窗和無痕視窗登入，可同時示範兩個角色。離開視窗再回來，或按 **Refresh workspace**，可取得最新資料。

| Account | 用途 | 固定密碼環境變數 |
|---|---|---|
| Customer A | 建單、追蹤、取消自己的合資格訂單 | `PASSWORD_CUSTOMER` |
| Customer B | 獨立的顧客帳戶，用於驗證訂單隔離 | `PASSWORD_CUSTOMER_B` |
| Operations | 批准、派車、選擇顧客代建單、核對舊單歸屬 | `PASSWORD_OPERATIONS` |
| Warehouse | 選倉區和包裝時間，倒數完畢後交接 | `PASSWORD_WAREHOUSE` |
| Driver | 查看分配的送貨工作、報告延誤、簽收 | `PASSWORD_DRIVER` |
| Admin | 查看可用庫存、補貨及調整紀錄 | `PASSWORD_ADMIN` |

新資料庫從 20 件開始。缺貨依然會記錄一張 Cancelled 訂單，庫存維持不變。派車後要由 Warehouse 確認交接，系統才會標記 Dispatched 和顯示 ETA。

### 伺服器部署與舊資料

Shared Server 需要能執行 Node.js 的主機及可寫入的持久化磁碟。執行 `npm ci` 後以 `npm start` 啟動。用 `PORT` 指定服務埠，用 `LOGITRACK_DB` 指定持久 SQLite 路徑。預設檔案是專案目錄的 `logitrack.db`。透過 HTTPS 反向代理部署時使用 `HTTPS_ONLY=1`，在主機的環境變數設定六個獨立密碼。重新啟動後需再次登入。

升級前先停止舊伺服器並備份 SQLite 檔。新版本以同一路徑開啟舊檔，啟動時在交易內加入所需欄位和記錄表。可重複啟動。舊訂單、單號、庫存、時間線、路線和簽收保留。舊 `customer` 帳戶沿用為 Customer A。由舊 Operations 帳戶代建、未標明顧客的訂單繼續由 Operations 查看。組員核實歸屬後，在該單的 **Customer for this legacy shipment** 選擇帳戶，再按 **Link customer**。沒有把握時先保留原歸屬。

## Teacher Demo 靜態部署

Teacher Demo 是 `dist/` 內的靜態網站，老師開啟一條網址便可用角色選單示範。每個瀏覽器分開保存資料，初始示範訂單預留 2 件，可用庫存為 18 件。**Reset demo** 會在確認後重建該網站在此瀏覽器的示範資料。

- **本機試用**：進入專案後執行 `python3 -m http.server 8080 --directory dist`，開啟 <http://localhost:8080>。
- **GitHub Pages**：把 `dist/` 裏的全部內容（包括 `assets/` 及 `vendor/`）放到發布分支根目錄，或預設分支的 `docs/`。在 **Settings → Pages → Deploy from a branch** 選對應分支及資料夾。開啟 Pages 顯示的正式網址，再按 **Try a sample shipment** 確認 SQLite 和追蹤介面已載入。資產使用相對路徑，支援 repository 子路徑。
- **其他靜態主機**：發布目錄設為 `dist/`。主機須能透過 HTTPS 提供靜態檔和 WebAssembly。瀏覽器須允許網站儲存與同源分頁鎖，才能保留進度並安全同步分頁。畫面會提示只保存在分頁記憶體的情況。

GitHub Pages 提供 Teacher Demo。需要跨人員共享訂單時，使用上面的 Shared Server 部署。路線與 ETA 屬課堂估算。已知地區節點包括油塘及九龍灣，其餘地址按所選區域估算。

## 老師 2 至 3 分鐘示範

| 時間 | 操作 | 預期畫面 |
|---|---|---|
| 0:00–0:25 | 按 **Try a sample shipment**，看完按 **Back to workspace**。 | 顯示 Approved、最近事件、進度和 HKT 時間，返回 Operations 工作台。 |
| 0:25–0:50 | 按 **Assign VAN-01**。把 **Demo role** 轉到 **Warehouse**，保留倉區 A1，按 **Start packing**。 | 看到 VAN-01 和 Driver 已分配。Warehouse 顯示包裝倒數。 |
| 0:50–1:25 | 等候約 30 秒，按 **Hand over to driver**，轉到 **Driver**。 | 顯示 Dispatched、油塘路線及示範 ETA。 |
| 1:25–1:55 | 按 **Report delay**，確認加 10 分鐘。按 **Capture signature**，在框內畫一筆，再按 **Confirm delivery**。 | 顯示新 ETA，其後顯示 Delivery confirmed。 |
| 1:55–2:20 | 把角色轉到 **Customer**，在 **My shipments** 按 **View tracking**。 | 頂部顯示實際簽收時間，下方按新到舊顯示物流事件。 |

同一瀏覽器再次示範時，可先按 **Reset demo** 並確認。
