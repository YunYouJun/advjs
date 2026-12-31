【图书室，放学后，内景】 {#start}

```yaml
type: actions
actions:
  - type: variables/set
    key: affection
    value: 0
```

> 夕阳把书架的影子拉到脚边。林夏抽出书里那张车票，翻到夹着它的那一页。

@林夏
这张环游票[^ticket]能当书签。六点闭馆前……再陪我读一页，好不好？

- [再陪她读一页](#page)

  ```yaml
  actions:
    - type: variables/increment
      key: affection
  ```

- [把书签夹进去，先走了](#leave)

[^ticket]: **云乐坊环游票**，小云在末班车上发的六站车票。林夏在背面写道：_留一页，给明天。_
