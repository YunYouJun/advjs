## 值班室 {#desk}

```yaml
type: when
condition: '!hasTicketStub && !hasPlatformLog'
```

> 末班车没有停靠。可值班员坚称，站台上少了一个人。

```yaml
type: when
condition: 'hasTicketStub && !hasPlatformLog'
```

> 票根背面写着「送站」。出站的半联，还好好地连在上面。

```yaml
type: when
condition: 'hasPlatformLog && !hasTicketStub'
```

> 放行簿上，23:42 的「一人出站」被改成了「无人」。

```yaml
type: when
condition: 'hasTicketStub && hasPlatformLog && !hasKeycard'
```

> 没剪开的送站票，和一行改过的记录。把它们叠在灯下。

```yaml
type: when
condition: hasKeycard
```

> 夹层里滑出一张门卡。背面是值班员的字：「我替她开了侧门。她不想让人知道自己回来了。」

- [翻看半张票根](#desk)

  ```yaml
  actions:
    - type: variables/set
      key: hasTicketStub
      value: true
  ```

- [查阅站台日志](#desk)

  ```yaml
  actions:
    - type: variables/set
      key: hasPlatformLog
      value: true
  ```

- [核对 23:42 站台放行记录](#desk)

  ```yaml
  when: hasTicketStub && hasPlatformLog
  actions:
    - type: variables/set
      key: hasKeycard
      value: true
  ```

- [盖上结案印章](#closed)

  ```yaml
  when: hasKeycard
  actions:
    - type: variables/set
      key: caseClosed
      value: true
  ```

## 归档 {#closed}

> 抽屉里有一张新照片。失踪的母亲和长大的女儿，站在同一把透明伞下。

```yaml
type: end
```
