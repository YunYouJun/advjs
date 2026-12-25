---
id: lin
name: 林管家
aliases:
  - 管家
tags:
  - 嫌疑人
attributes:
  template: mystery
  ai:
    visibility: gm-only
    excludeFields:
      - secret
      - motive
  mystery:
    publicIdentity: 庄园执事，掌管全部钥匙与钟楼维护
    secret: 22:00 曾借检修名义从二楼维修暗门进入书房
    motive: 老主人打算次日公开早年账目漏洞
    alibi: 自称 22:00 至 22:30 一直在厨房烧热水
    clues:
      - clue_watch
      - clue_receipt
    redHerrings:
      - clue_torn_letter
    suspicionInitial: 1
---

## 性格

克制、礼貌，说话总是滴水不漏，但提起维修间钥匙时会短暂避开目光。
