@阿汐
最后一艘邮船还在雾里。能帮我引它回港吗？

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
东岸有座灯塔，南边的栈桥上有口雾钟。选一处发出信号，船长就知道往哪走了。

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
看，灯光穿过雾了！船头那盏小灯闪了两下，是船长在向你道谢。

```yaml
type: when
condition: 'signal == "bell"'
```

@阿汐
听见回声了吗？那是船长敲着船舷，跟你的钟声一唱一和呢。

```yaml
type: end
```

## 留步 {#later}

@阿汐
好呀，我在邮局门口等你。等你想好了，再来找我。

```yaml
type: end
```
