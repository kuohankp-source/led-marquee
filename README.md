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
