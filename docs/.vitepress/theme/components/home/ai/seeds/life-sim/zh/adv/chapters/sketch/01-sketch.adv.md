---
plotSummary: 六岁夏天，你在巷口捡到一只旧铁皮小车。
---

## 铁皮小车

> 槐树荫下很凉快。你蹲在路边，反复拨弄一只掉了漆的铁皮小车，直到前轮又肯慢慢往前滚。

- 把小车借给邻居阿明

  ```yaml
  actions:
    - type: variables/push-unique
      key: bonds
      value: 邻居阿明
    - type: variables/increment
      key: mood
      by: 1
  ```

- 留着自己拆开看

  ```yaml
  actions:
    - type: variables/push-unique
      key: traits
      value: 爱拆东西
  ```
