## 六岁 {#age6}

```yaml
type: actions
actions:
  - type: variables/set
    key: age
    value: 6
```

> 夏天的傍晚很长。你在巷口捡到一只掉了漆的铁皮小车，蹲在槐树下面研究它怎么才能重新滚起来。

- [把小车送给邻居的小孩](#age12)

  ```yaml
  actions:
    - type: variables/push-unique
      key: bonds
      value: 巷口的阿明
    - type: variables/increment
      key: mood
      by: 1
  ```

- [自己留着，拆开研究](#age12)

  ```yaml
  actions:
    - type: variables/push-unique
      key: traits
      value: 爱拆东西
  ```

## 十二岁 {#age12}

```yaml
type: actions
actions:
  - type: variables/set
    key: age
    value: 12
```

> 毕业前的那个午后，黑板擦落下一层白粉。窗外有人在打羽毛球，风把草坪的气味吹进了教室。

- [约阿明去海边骑车](#age18)

  ```yaml
  actions:
    - type: variables/increment
      key: health
      by: 1
    - type: variables/increment
      key: mood
      by: 1
  ```

- [在图书馆看完一整套旧地图](#age18)

  ```yaml
  actions:
    - type: variables/push-unique
      key: traits
      value: 喜欢看地图
    - type: variables/increment
      key: wealth
      by: 1
  ```
