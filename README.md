# zhihuext

知乎的浏览器插件，作为一个小助手提供内容抓取的服务。

## 功能
- 支持下载某个用户的**所有**回答的内容，导出为json文件
- 支持内容转换为markdown，新增了markdown字段
   - 查看数据 `cat /Users/zhaowu/Downloads/answers_userid.json  | jq '.[]|{question:.question.title, content:.markdown}'`
   - 可以做数据过滤，比如点赞数超过100的回答：`jq '.[]|select(.voteup_count>200)|{question:.question.title, content:.markdown}'`
   - 查看数据量：`jq '[.[] | select(.voteup_count>300)] | length'`


## 截图

### 在zhihu的用户页面时，logo会进行提醒
![](docs/toolbar_active.png)

### 导出过程提示框
![](docs/exporting.jpg)