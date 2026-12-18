# Rootmap

ดูรากศัพท์ของคำในภาษาจีน (HSK 2.0/3.0), ญี่ปุ่น (JLPT N5–N1) และอังกฤษ ว่าแต่ละคำประกอบจากตัวอักษรหรือ prefix/suffix อะไร เชื่อมไปคำไหนได้อีก และฝึกด้วย flashcard แบบ spaced repetition

เปิดใช้ที่ https://prapathomsit.github.io/rootmap/

## ฟีเจอร์
- ค้นหาด้วยตัวอักษร พินอิน (มีหรือไม่มีวรรณยุกต์ก็ได้) คานะ คำไทย หรือส่วนประกอบ
- เลือกระดับ HSK 3.0 / HSK 2.0 / JLPT / ความถี่คำอังกฤษ ดูได้ทีละระดับหรือรวมระดับก่อนหน้า
- หน้าคำ: แยกส่วนประกอบ, graph ความเชื่อมโยง, คำในตระกูลเดียวกัน, ลำดับขีด, ปุ่มฟังเสียง
- Flashcard แบบ spaced repetition (ลืม/ยาก/จำได้/ง่าย) มีโหมดกลับด้านและโหมดพิมพ์คำตอบ ฝึกตามระดับหรือตามตระกูลคำได้
- แผนที่ความคืบหน้าแบบตาราง HSK
- ตัวนับคนออนไลน์แบบ realtime มุมขวาบน
- ไม่ต้อง login ไม่มี cookie ความคืบหน้าเก็บในเบราว์เซอร์และ export ได้

## โครงสร้าง
- `docs/`: ตัวเว็บ static (GitHub Pages เสิร์ฟจากโฟลเดอร์นี้)
- `scripts/`: script สร้างข้อมูล
  - `prep_lists.py`: เลือกคำอังกฤษและญี่ปุ่น
  - `translate_list.py`: แปลเป็นไทยและเก็บลง cache
  - `build.py`: สร้างไฟล์ `docs/data/<lang>/data.json`
- `cache/`: คำแปลไทยที่แปลแล้ว

### สร้างข้อมูลใหม่
```sh
# ดาวน์โหลดข้อมูลดิบไว้ใน raw/ (ดู URL ด้านล่าง) แล้วรัน
python3 -I scripts/prep_lists.py raw cache
python3 -I scripts/translate_list.py zh-CN cache/zh_terms.txt cache/th_zh.json   # ทำซ้ำกับ en / ja
python3 -I scripts/build.py raw cache docs/data
python3 -I scripts/build_senses.py cache docs/data   # ความหมายตามบริบท + ประโยคตัวอย่าง
```

## ค่าใช้จ่าย 0 บาท
- โฮสต์บน GitHub Pages
- ตัวนับคนออนไลน์ใช้ MQTT broker สาธารณะของ EMQX ผ่าน WebSocket
- ยอดผู้เข้าชมใช้ Abacus counter API
- ลำดับขีดโหลดจาก CDN ของ Hanzi Writer

ทั้งหมดฟรีและไม่ต้องสมัครบัญชี

## แหล่งข้อมูลและ license
- HSK: [drkameleon/complete-hsk-vocabulary](https://github.com/drkameleon/complete-hsk-vocabulary) (MIT)
- ตัวอักษร: [Make Me a Hanzi](https://github.com/skishore/makemeahanzi) (LGPL-3.0 / Arphic Public License)
- JLPT: [jamsinclair/open-anki-jlpt-decks](https://github.com/jamsinclair/open-anki-jlpt-decks) (MIT)
- รากคำอังกฤษ: [MorphyNet](https://github.com/kbatsuren/MorphyNet) (CC BY-SA 3.0)
- ความถี่คำ: [hermitdave/FrequencyWords](https://github.com/hermitdave/FrequencyWords) (CC BY-SA 4.0)

- ความหมายแยกตามบริบทและตัวอย่าง: [Wiktionary](https://en.wiktionary.org/) ผ่าน [kaikki.org](https://kaikki.org/) (CC BY-SA 4.0)
- คำแปลไทยที่คนเขียน: [Wiktionary ภาษาไทย](https://th.wiktionary.org/) (CC BY-SA 4.0)
- ประโยคตัวอย่างภาษาจีน: [Tatoeba](https://tatoeba.org/) (CC BY 2.0 FR)

ไฟล์ข้อมูลใน `docs/data/` ที่ได้จาก Wiktionary, MorphyNet และ FrequencyWords ใช้ license CC BY-SA 4.0

### คำแปลไทยมาจากไหน
เว็บเลือกคำแปลตามลำดับนี้ และแสดงที่มากำกับทุกความหมาย
1. Wiktionary ภาษาไทย หรือตารางคำแปลไทยใน Wiktionary ภาษาอังกฤษ ซึ่งคนเขียน
2. Claude เขียนคำแปลแยกทีละความหมาย พร้อมชนิดคำ สำหรับคำจีน HSK 1–3 ที่ Wiktionary ภาษาไทยไม่มี (`cache/claude_zh/`) ยังไม่มีคนตรวจ
3. Google Translate แปลจากคำอธิบายภาษาอังกฤษ ใช้เมื่อไม่มีสองแหล่งแรก
