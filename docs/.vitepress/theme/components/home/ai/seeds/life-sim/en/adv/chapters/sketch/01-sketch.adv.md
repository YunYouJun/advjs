---
plotSummary: At six, you found a chipped tin car beneath the locust tree.
---

## The Tin Car

> The shade under the locust tree stays cool all afternoon. You turn a chipped tin car in your palms until its front wheel spins again.

- Lend it to Sam next door

  ```yaml
  actions:
    - type: variables/push-unique
      key: bonds
      value: Neighbor Sam
    - type: variables/increment
      key: mood
      by: 1
  ```

- Keep it and see how it works

  ```yaml
  actions:
    - type: variables/push-unique
      key: traits
      value: Curious tinkerer
  ```
