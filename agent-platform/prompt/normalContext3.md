我需要你帮我改一下，添加一个默认的agent，如果没有明显判断使用某一个agent，就是用默认agent，基于置顶上下文回答一些普通问题（所以需要一个地方设置当前在哪个目录下作为基础上下文，如果没设置就当作全局）

---

我现在准备做的这个平台，大模型使用需要比较精细化。agent选择时，需要先选择provider，然后是这个provider里面提供的模型选择。当前有两个provider，一个是/Users/226838/Documents/company/project_agent/dailyWork/llmConfig.json这里的，一个是当前账号的 github copilot，大模型配置都放到这个里面，最好每一个同步上去的模型都进行一个最小单元测试，保证可以调通。因为我发现 DeepSeek-V4-Pro 可以提问，但是Kimi-K2.6会报错❌ Error: Provider not found for model: Kimi-K2.6。

---

需要加一些 tool （加到agent-platform/packages/tools）里面，这是基础工具：
1.jira内容获取
2.jira推送comment
可以参考（/Users/226838/Documents/company/project_agent/owb_agent/.github/skills下面的，在我这个架构中tool更符合定位，skill需要有一些具体的业务意义）3.
