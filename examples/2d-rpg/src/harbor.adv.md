@阿汐
听，末班邮船又绕回来了。云乐坊的小云还在等船上的一封信。能帮我引它进港吗？

- [交给我吧](#guide)

  ```yaml
  id: guide
  ```

- [我先逛一会儿](#later)

  ```yaml
  id: later
  ```

## 引航 {#guide}

@阿汐
东岸有座灯塔，南边的栈桥上有口雾钟。选一处给船长报个信，咱们还赶得上天亮前送到。

```yaml
type: activity
use: harbor/signal
input:
  voyage: last-mail
```

```yaml
type: when
condition: 'signal == "lamp"'
```

@阿汐
灯光穿过雾了！船头的小灯也回闪了两下。瞧，邮袋签上写着「云乐坊演示室 · 小云转交」。

```yaml
type: when
condition: 'signal == "bell"'
```

@阿汐
听，钟声停了，船长还在敲船舷呢。笃、笃。瞧，邮袋签上写着「云乐坊演示室 · 小云转交」。

```yaml
type: end
```

## 留步 {#later}

@阿汐
好呀，我在邮局门口等你。要是碰上小云，先别告诉她船又迷路啦。

```yaml
type: end
```
