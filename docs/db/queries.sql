-- Q1. 테이블별 레코드 수는 아래 db_rows_v1.1.txt 참조
-- Q2. 생육 단계별 평균 온도 유지율·DLI·LED 사용 시간
SELECT s.name AS 생육단계, COUNT(*) AS 일수,
       ROUND(AVG(d.temp_in_range_pct),1) AS 온도유지율,
       ROUND(AVG(d.dli),1) AS 평균DLI, ROUND(SUM(d.led_hours),1) AS LED시간
FROM daily_summary d JOIN stage_target s ON d.stage_id = s.stage_id
GROUP BY s.stage_id ORDER BY s.stage_id;
-- Q3. 구동기별 ON 전환 횟수
SELECT a.kind AS 구동기, SUM(c.state) AS ON횟수
FROM control_log c JOIN actuator a ON c.actuator_id = a.actuator_id
GROUP BY a.kind ORDER BY ON횟수 DESC;
-- Q4. 주차별 수확량 (착과 후 수확까지 평균 일수 포함)
SELECT strftime('%Y-%W', harvested_at) AS 주차, COUNT(*) AS 수확과수,
       ROUND(COUNT(*)*15/1000.0,2) AS 추정kg,
       ROUND(AVG(julianday(harvested_at)-julianday(set_date)),1) AS 착과후일수
FROM fruit GROUP BY 주차 ORDER BY 주차;
-- Q5. 경보 목록
SELECT ts, level, message FROM alert ORDER BY ts;
-- Q6. 특정 날짜의 시간대별 온도 (센서 이력 조회)
SELECT substr(r.ts,12,5) AS 시각, r.value AS 온도
FROM sensor_reading r JOIN sensor s ON r.sensor_id = s.sensor_id
WHERE s.kind='temp' AND r.ts LIKE '2026-10-01%' AND substr(r.ts,15,2)='00';
