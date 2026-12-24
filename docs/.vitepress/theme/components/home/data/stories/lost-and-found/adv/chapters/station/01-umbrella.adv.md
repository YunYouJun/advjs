【末班电车，雨夜，内景】 {#station}

@小云
这把透明伞坐了三趟末班车。今晚，终于有人来接它了。

- [查看伞签](#tag)
- [盖章归还](#return)
- [留在车上](#wait)

## 伞签 {#tag}

@小云
LN-07。伞柄上刻着「1997-07」。车门外的老人，报的也是这个号码。

- [盖章归还](#return)
- [留在车上](#wait)

## 交还 {#return}

```yaml
type: actions
actions:
  - type: variables/set
    key: umbrellaStatus
    value: returned
  - type: variables/set
    key: waterRing
    value: true
  - type: variables/set
    key: claimant
    value: 1997-07
```

@小云
他说，那年七月，是女儿第一次来车站接他。你看，座位上还留着一圈雨。

```yaml
type: end
```

## 留存 {#wait}

@小云
那就再等一站吧。有人走得慢，要多给他一点时间。

```yaml
type: end
```
