# P19. 실제 구현 코드 요청 (원문, v3.0)

```
이제 이 스마트 팜을 실제로 코드로 구현해서 만든다면 어떻게 코드를 짜면 되고 코드들에 대한 보고서를 작성해줘
```

진행 순서
1. 기존 제어 판단(controllers)은 그대로 두고, 시뮬레이터 자리에 들어갈 장치 계층(hw/)을 설계
2. Modbus 센서·GPIO 릴레이·카메라·벌통 계수기 드라이버와 가짜 장치(mock) 작성
3. 실제 장비에서 꼭 필요한 안전장치(safety.py)와 벽시계 제어 서비스(service.py) 작성
4. dry-run(가짜 장치)으로 3일 실행 → 문제 발견·수정
   - heartbeat 폴더가 없으면 매 주기 오류 → 모든 장치가 꺼짐 → 감시 실패가 제어를 멈추지 않게 수정
   - 가짜 장치에서 펄스(약액 펌프)가 온실에 반영되지 않음 → mock 수정
5. 시험 27개 추가 → 문제 발견·수정
   - 기존 RGB 수확 규칙이 주황 열매도 '완숙'으로 판정 → 카메라는 색상(Hue)으로 판정
   - 응답 없는 센서 값(NaN)을 DB에 넣다가 주기 전체 실패 → 값 없는 센서는 기록 건너뜀
6. 결과: 시험 50개 통과, 최소 유지 시간으로 환기창 켜짐 5일 282회 → 164회

→ 산출물: `smartfarm/hw/`, `smartfarm/safety.py`, `smartfarm/service.py`, `config/farm.example.toml`, `deploy/smartfarm.service`, `requirements-hw.txt`, `tests/test_hw.py`·`test_safety.py`·`test_service.py`, `docs/HARDWARE_GUIDE.md`

# P20. 실제 구현 보고서 요청 (원문)

```
실제 보고서를 만들어줘. 전에 완성했던 보고서의 내용과 이어지게끔. ~이다. 한다. 체로. 그리고 몇절 몇절 이렇게 하면 헷갈리니 정확히 정리해서 다른 표현 써줘
```

- 확인 질문으로 형식(Word)과 구성(앞 보고서를 이어받는 별도 보고서)을 정함
- 문체를 '~이다/한다'로 통일, 'O.O절' 번호 참조 대신 장 제목으로 가리킴, 소제목 번호 없앰
→ 산출물: `방울토마토_스마트팜_실제구현보고서.docx` (18쪽), `tools/build_impl_report.js`, `docs/figures/hw_architecture.png`
