# Studio キセキ

メロディオンの練習サイトです。「パッヘルベルのカノン」の、ハ長調に移した練習用編曲が入っています。

- 再生に合わせて楽譜のバーが進み、鍵盤とドレミが音を示します。速度を変えたり、再生位置を選んで区間リピートを設定したりできます。
- 「ギターコード」をオンにすると、コードを含む楽譜にコード名を表示します。
- 「楽譜を追加」から MusicXML（.musicxml、.xml、.mxl）、PDF、JPEG、PNG、WebP を取り込めます。1ファイルは最大15 MBです。
- MusicXML は再生でき、PDF と写真は閲覧用です。追加した楽譜はブラウザに保存されます。端末やブラウザを変える場合は、楽譜を取り込み直してください。

## 開発

Node.js 24 で `npm ci`、`npm run dev` を実行してください。`npm run build` で GitHub Pages 用のファイルが `dist/` に出力されます。GitHub Pages の Source を GitHub Actions にすると、main への push で公開できます。

楽譜の描画と MIDI 変換には [Verovio](https://github.com/rism-digital/verovio) を使用しています。
