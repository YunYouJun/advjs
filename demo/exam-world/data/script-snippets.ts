export interface ScriptSnippet {
  id: string
  label: string
  file: string
  summary: string
  code: string
}

export const scriptSnippets: ScriptSnippet[] = [
  {
    id: 'prologue',
    label: '01 序幕与二周目',
    file: 'public/md/chapters/01-prologue.adv.md',
    summary: '用 Markdown 写对白、免责声明分支、二周目吐槽、闪白震屏和术语脚注。',
    code: `## 如果电话亭 {#start}

\`\`\`yaml
type: when
condition: playCount >= 1
\`\`\`

@考官
等等……监控显示你已经重考过至少一次了。这次带没带上一周目的小抄，监考系统可都记着呢！

- [对着话筒许愿：如果全世界都是做题王！](#wish)
- [先看一眼电话亭侧面的免责声明](#disclaimer)

## ISO-985 许愿免责条款 {#disclaimer}

> **第二条**：若许愿后出现「看云朵自动作辅助线」「喝水前先求定义域」等症状，均属正常应试反应，恕不退费。

## 世界线切换 {#wish}

\`\`\`yaml
type: camera
action: flash
color: white
duration: 380
\`\`\`

@卷王同桌
早自习铃响了！黑板写着距人生大考还有 0 天，你一个全校第一的「做题王」，还有空盯着窗外发呆？[^做题王]`,
  },
  {
    id: 'simple-solution',
    label: '03 解法变简单了',
    file: 'public/md/chapters/03-simple-solution.adv.md',
    summary: 'NVL 试卷阅读理解选择题 + 自定义 Vue 答题卡插件 + 核心热梗名场面。',
    code: `\`\`\`yaml
type: reading
action: enter
surface: paper
title: 2027 年全国统一情感资格考试（甲卷）
choiceStyle: inline
echoChoice: true
transition: fade
\`\`\`

> 放学后，窗边的微风吹动了草稿纸。**她**抬头看着你手里写了三页的拉格朗日证明，小声说：“{你人真的很好|好人卡预警}，但我最近想专注学习——”{wait:260}

- [A. 欲抑先扬，委婉发好人卡（标准答案）](#reading-a)
- [B. 说明我确实优秀，她一定暗恋我！](#reading-b)
- [C. 管它什么修辞，先问问小云想吃什么](#reading-c)

\`\`\`yaml
type: activity
use: exam-world/answer-sheet
input:
  title: 压轴大题：草稿纸上的最优解法（12 分）
\`\`\`

> 你擦掉了黑板上密密麻麻的三行拉格朗日，一笔一画地画出了两朵小云，正在认真分着三颗糖。

\`\`\`yaml
type: when
condition: solutionStyle == "simple"
\`\`\`

@卷王同桌
等等——你平时三行就能秒杀的拉格朗日呢？**做题王，你的解法怎么变简单了？！**`,
  },
  {
    id: 'meta-exam',
    label: '05 引擎防作弊与多结局',
    file: 'public/md/chapters/05-meta-exam.adv.md',
    summary: '引擎下场拉起逃跑按钮互动，并用互斥条件把 5 种结局路由清楚。',
    code: `\`\`\`yaml
type: activity
use: exam-world/anti-cheat
\`\`\`

- [拆封领取成绩单：新任出题人](#end-new-examiner)

  \`\`\`yaml
  id: open-end-new-examiner
  when: metaTakeover
  \`\`\`

- [拆封领取成绩单：痛失“解：”字](#end-forgot-jie)

  \`\`\`yaml
  id: open-end-forgot-jie
  when: '!metaTakeover && forgotJie && !ranAway && syncScore < 4'
  \`\`\`

- [拆封领取成绩单：解法变简单了](#end-simple-solution)

  \`\`\`yaml
  id: open-end-simple-solution
  when: '!metaTakeover && syncScore >= 4 && !ranAway'
  \`\`\`

- [拆封领取成绩单：跑吧，做题王](#end-run-away)

  \`\`\`yaml
  id: open-end-run-away
  when: '!metaTakeover && (ranAway || (rebelScore >= 4 && !forgotJie && syncScore < 4))'
  \`\`\`

- [拆封领取成绩单：全国卷状元](#end-top-scorer)

  \`\`\`yaml
  id: open-end-top-scorer
  when: '!metaTakeover && !ranAway && rebelScore < 4 && syncScore < 4 && !forgotJie'
  \`\`\``,
  },
]
