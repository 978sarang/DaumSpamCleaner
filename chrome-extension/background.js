// PC 프로그램(body_service.py)이 확장 폴더에 쓴 본문 점수 파일을 읽어 다음 메일 탭에 전달. 네트워크는 쓰지 않음
chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (msg !== "dsc-body-scores") return;
  fetch(chrome.runtime.getURL("body_scores.json"), { cache: "no-store" }).then((r) => r.json()).then(reply, () => reply(null));
  return true;
});
