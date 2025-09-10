# zhihuext

知乎的浏览器插件，作为一个小助手提供内容抓取的服务。

## 功能
- 支持下载某个用户的**所有**回答的内容，导出为json文件
- 支持内容转换为markdown，新增了markdown字段
   - 查看数据 `cat answers_userid.json  | jq '.[]|{question:.question.title, content:.markdown}'`
   - 可以做数据过滤，比如点赞数超过100的回答：`jq '.[]|select(.voteup_count>200)|{question:.question.title, content:.markdown}'`
   - 查看数据量：`jq '[.[] | select(.voteup_count>300)] | length'`


## 截图

### 在zhihu的用户页面时，logo会进行提醒
![](docs/toolbar_active.png)

### 导出过程提示框
![](docs/exporting.jpg)

## 有趣的用法

生成只包含question和content的json文件：
`cat answers_userid.json  | jq '.[]|select(.voteup_count>200)|{question:.question.title, content:.markdown}' > data.json`

提示词给到大模型
```text
这是知乎上一个作者回答的一些问题，请帮我总结这个作者的文笔特点，给出一份详细的介绍，后续我将其用于大模型的提示词来进行新的问题的回答，要保留这个作者的文风。
```

然后继续使用大模型进行回答：
```text
基于上面的设定，回答如下新问题：你见过最好的服务是什么？
```

效果确实很有意思。