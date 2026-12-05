// mock-data.json → mock-data.js (file:// 로 열 때 fetch가 막히는 경우용 내장 사본)
// mock-data.json을 수정하면 실행: node build-mock.js
const fs = require("fs");
const data = JSON.parse(fs.readFileSync(__dirname + "/mock-data.json", "utf8"));
fs.writeFileSync(__dirname + "/mock-data.js",
  "// 자동 생성 파일 – 직접 수정하지 말고 mock-data.json 수정 후 `node build-mock.js` 실행\n" +
  "window.CG_MOCK_EMBEDDED = " + JSON.stringify(data, null, 2) + ";\n");
console.log("mock-data.js 생성 완료");
