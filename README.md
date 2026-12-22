# 字幕機連線測試（iPixel Color / LED_BLE_）

不經 iPixel App，用 Android Chrome 的 Web Bluetooth 直接連 LED_BLE_ 開頭的彩色字幕機。

- `index.html`：測試頁面（連線多台、查像素尺寸、傳外框／眼睛／箭頭／文字測試圖，可設定左右鏡像）
- `protocol.js`：字幕機藍牙協定（之後做正式 App 會沿用）

需要 HTTPS 網址（例如 GitHub Pages）才能用藍牙。協定參考開源專案 pypixelcolor 與 ipixel-remote（皆為 MIT 授權）。
