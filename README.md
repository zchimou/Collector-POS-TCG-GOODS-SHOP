# Collector POS

卡牌店和动漫周边店的收银与库存管理系统。Android 可以单机使用，连接自建服务器后可让多台设备共享商品、库存和经营记录。

## 下载与上手

从 [v1.0.1 发布页](https://github.com/zchimou/Collector-POS-TCG-GOODS-SHOP/releases/tag/v1.0.1) 下载。

| 使用方式 | 所需文件 | 下一步 |
| --- | --- | --- |
| Android 单机使用 | `Collector-POS-v1.0.1.apk` | 安装后创建管理员账号，开始添加商品 |
| 多设备同步与网页后台 | APK 和 `Collector-POS-Server-v1.0.1.zip` | 在服务器运行安装脚本，让各设备连接同一个账本 |
| 已用官方 ZIP 部署 1.0.0 | [update-server.sh](https://github.com/zchimou/Collector-POS-TCG-GOODS-SHOP/releases/download/v1.0.1/update-server.sh) | [一键升级至 1.0.1](docs/DEPLOYMENT.md#update101) |

- [使用教程](docs/USER-GUIDE.md) 涵盖首次设置、商品库存、收款退款、订单口袋、自提、盘库、小票打印和备份。
- [部署教程](docs/DEPLOYMENT.md) 涵盖 Linux 和 Docker Compose、同步密钥、HTTPS、多设备接入、备份和升级。

## 主要功能

- 收银、退款、挂单口袋、商品扫码、库存流水和盘库。
- 分店库存、管理员与店员账号、经营统计和蓝牙小票。
- 自提打包、取货凭证、门店扫码核销、手动抽奖码。
- 自建服务器提供增量同步、网页版收银、经营后台和自提打包页。宝可梦新品自动建档可由管理员开启。

## 项目目录

| 路径 | 内容 |
| --- | --- |
| `pos/` | POS 界面与业务逻辑。安卓内嵌界面和网页收银共用。 |
| `tcgshop-android/` | Android 容器、扫码和打印桥接、更新机制、构建脚本 |
| `server/` | 同步 API、经营后台、自提打包页、目录服务及 Docker 配置 |
| `docs/` | 部署和日常操作教程 |

## 从源码构建 Android APK

如果需要修改源码后自行打包，请在 Windows 安装 PowerShell 7、JDK 21、Android SDK Platform `android-37.0` 和 Build Tools `36.0.0`。准备自己的签名文件，将签名文件和密钥密码分别放在环境变量 `COLLECTOR_KS_PASS` 与 `COLLECTOR_KEY_PASS` 中。以下路径和密钥别名按实际安装位置填写。

```powershell
./tcgshop-android/build-release.ps1 -SdkRoot 'C:\Android\Sdk' -JdkRoot 'C:\Java\jdk-21' -SigningKey 'C:\Keys\collector.jks' -KeyAlias 'collector'
```

生成文件位于 `tcgshop-android/Collector-POS-v1.0.1.apk`。同一套安装要覆盖升级，需继续使用相同的签名密钥。第三方扫码库的许可及来源见 [pos/vendor](pos/vendor/)。
