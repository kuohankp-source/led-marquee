# 字幕機看板編輯器（iPixel Color / LED_BLE_）

不經 iPixel App，用 Android Chrome 的 Web Bluetooth 直接連 LED_BLE_ 開頭的彩色字幕機，專門做活動看板。

網址：https://kuohankp-source.github.io/led-marquee/

- `index.html`：看板編輯器（節目單、LED 實際像素預覽、手機內儲存、匯出匯入、推送到多台字幕機）
- `render.js`：節目 → 字幕機畫格（預覽和送出用同一套）
- `gif.js`：把整套節目做成會重播的 GIF，一次送上字幕機
- `protocol.js`：字幕機藍牙協定
- `test.html`：連線測試頁（外框、眼睛、箭頭測試圖）
- `FORMAT.md`：節目檔格式，給 AI 或人寫節目用

需要 HTTPS 網址（例如 GitHub Pages）才能用藍牙。協定參考開源專案 pypixelcolor 與 ipixel-remote（皆為 MIT 授權）。

## 推送 vs 存進字幕機

- **推送**（預設）：節目送到節目格 0，只顯示、不存，斷電就不見。
- **存進字幕機**（試驗中）：送到節目格 1–10，存在字幕機自己的記憶體，斷電後還在。封包跟推送一樣，只差最後一個 byte（節目格號碼）。
  - 安全規則：一次只存一台；只能存「剛剛在這台推送過、播得正常」的同一份檔案（比對長度＋CRC32）；每台第一次只能存 5 KB 以下的小節目；存的時候一律用一般速度。
  - 其他指令：播放節目格 `07 00 08 80 01 00 n`、刪除節目格 `07 00 02 01 01 00 n`（只刪一格，不動設定）。
  - 清除全部記憶體的指令 `04 00 03 80` 會連設定一起清掉，網頁不提供。

## 用連結匯入節目

`https://kuohankp-source.github.io/led-marquee/?import=samples/檔名.json` 會自動匯入 repo 裡 `samples/` 的節目檔（只接受這個資料夾、英數檔名）。
- `samples/test-7kb.json`：7 KB、54 格，已確認能存進字幕機、斷電後還在。
- `samples/test-b-few-frames.json`：20 張雜點圖、20 格、16.6 KB（要分兩段傳），用來分辨存不進去是檔案太大還是格數太多。
