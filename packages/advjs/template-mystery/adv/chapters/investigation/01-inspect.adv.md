【书房，夜晚，内景】 {#start}

> 离天亮还有两个小时。你决定先确认两件最关键的物证。

- [检查窗台上的停摆怀表](#inspect-watch)

  ```yaml
  actions:
    - type: variables/set
      key: clue_watch
      value: true
    - type: variables/push-unique
      key: clues
      value: clue_watch
  ```

- [先去客厅翻看炉边的废纸](#check-receipt)

## 检查怀表 {#inspect-watch}

> 你翻开怀表后盖，内侧沾着一点淡黑色的钟楼机油。

```yaml
type: actions
actions:
  - type: variables/set
    key: clue_watch
    value: true
  - type: variables/push-unique
    key: clues
    value: clue_watch
```

- [接着去客厅核对票据](#check-receipt)

## 核对票据 {#check-receipt}

【客厅，夜晚，内景】

> 客厅壁炉边掉落着一张被雨水浸湿的检修收据，上面签着林管家的名字，时间正是二十二点零五分。

```yaml
type: actions
actions:
  - type: variables/set
    key: clue_receipt
    value: true
  - type: variables/push-unique
    key: clues
    value: clue_receipt
  - type: variables/increment
    key: suspicion_lin
    by: 1
```

@林知
两份证据的时间线刚好重叠。是时候把真相摊在桌面上了。

- [前往指认现场](deduction#showdown)
