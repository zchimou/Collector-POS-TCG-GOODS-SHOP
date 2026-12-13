# Collector POS 自建服务器部署教程

单机使用只需安装 APK。以下步骤适用于手机、平板和网页版共用一个账本的场景。

## 1. 准备 Linux 主机

使用能够运行 Docker Engine 和 Compose 插件的 Linux 主机。部署账号需能运行 Docker，并有权限写入部署目录。首次构建会下载 Node、Python 基础镜像，宝可梦新品容器还需安装 Pillow。按系统对应的步骤安装 Docker。 [Docker Engine 安装文档](https://docs.docker.com/engine/install/)

```sh
docker --version
docker compose version
```

## 2. 安装服务器并生成同步密钥

### 使用 Releases 安装包

从 [Releases](https://github.com/zchimou/Collector-POS-TCG-GOODS-SHOP/releases/latest) 下载 `Collector-POS-Server-v1.0.1.zip` 和 APK。服务器需有 `unzip` 和 `curl`，将 ZIP 放到服务器，在有写权限的目录中运行：

```sh
mkdir -p "$HOME/collector-pos"
unzip ./Collector-POS-Server-v1.0.1.zip -d "$HOME/collector-pos"
cd "$HOME/collector-pos"
sh install.sh
docker compose ps
```

### 从 Git 源码部署

```sh
git clone --branch v1.0.1 https://github.com/zchimou/Collector-POS-TCG-GOODS-SHOP.git "$HOME/collector-pos-source"
cd "$HOME/collector-pos-source/server"
sh install.sh
docker compose ps
```

后续命令都在包含 `compose.yaml` 和 `.env` 的目录运行。安装脚本在首次运行时生成 `.env`，其中 `SYNC_TOKEN` 是设备共用的同步密钥，默认主机端口为 `5780`。请在服务器上用文本编辑器查看 `.env`，避免把密钥发送到公开频道。已部署的实例保留这个文件即可沿用原密钥。需要自定义密钥时，在首次运行前自行创建仅管理员可读的 `.env`，填入至少 16 字符的 `SYNC_TOKEN`。同步密钥与 App 登录密码分别管理。

```sh
curl -fsS http://127.0.0.1:5780/ -o /dev/null
docker compose logs --tail=40 pos
```

## 3. 选择设备的服务器地址

**同一局域网。** 安卓设备可填写类似 `http://192.168.1.20:5780` 的服务器内网 IPv4 地址，按实际地址替换。`127.0.0.1` 仅适用于运行服务的主机本身。需要在其他设备的浏览器使用网页收银、账号初始化和摄像头时，请使用可信 HTTPS 证书。

**外网或 HTTPS。** 将域名的 DNS 指向服务器，在主机上运行反向代理。以 Caddy 为例，确认该域名可通过服务器的 80 和 443 端口完成证书签发，然后将 `.env` 中的 `POS_BIND` 设为 `127.0.0.1` 并再次运行 `sh install.sh`。 [Caddy HTTPS 配置说明](https://caddyserver.com/docs/quick-starts/https)

```caddyfile
pos.example.com {
    reverse_proxy 127.0.0.1:5780
}
```

将 `pos.example.com` 替换为自己的域名。通过 HTTPS 访问首页，确认浏览器正常打开后，在 App 填写相同的根地址，例如 `https://pos.example.com`。反向代理需要保留本应用使用的 `Authorization`、`ETag` 和 `If-Match` 等头部。设备地址填写域名或根地址即可。

## 4. 连接第一台设备及其他设备

1. 在 Android 上安装 APK。第一台设备先创建管理员账号。已有单机账本时，使用那台设备执行首次上传。
2. 在「数据与设置 → 数据同步 → 高级设置」填写服务器地址及 `SYNC_TOKEN`，点「测试连接」。连接成功后点「保存设置」，再点「立即同步」，核对上次成功同步时间。
3. 第二台设备进入登录页，选择「从服务器连接已有店铺」，填写相同地址和密钥。预览店名和账本摘要后，按屏幕提示输入「载入服务器」，再使用已同步的账号登录。
4. 用一件测试商品确认两台设备均能看到更新。新设备已有独立账本时，载入前先导出本机备份，因为载入会替换本机账本和账号。

日常销售和退款可先在设备上记录，恢复联网后同步。已连接服务器的设备需要联机完成自提核销，由服务端统一确认取货状态。

| 页面 | 路径 |
| --- | --- |
| 网页收银 | `/` |
| 网页经营后台 | `/api/admin` |
| 网页自提打包 | `/api/packing` |

经营后台和自提打包使用已同步的管理员账号。日常收银、库存、门店核销和蓝牙打印的操作见 [使用教程](USER-GUIDE.md)。

## 5. 开启宝可梦新品自动建档

等第一台设备完成同步，管理员在 App「数据与设置 → 宝可梦新品」开启开关。新品处理由 `catalog` 容器运行，服务器需要能够访问宝可梦中国官网及其商品图片站。首次启用登记已在列表中的公告，之后每 15 分钟检查一次；能识别完整规格的商品按建议售价建档，初始库存为 0。

```sh
docker compose logs --tail=80 catalog
```

## 6. 备份和升级

<a id="update101"></a>
### 从官方 ZIP 版 1.0.0 一键升级到 1.0.1

仅适用于 Linux 上按本教程解压安装、沿用默认 Compose 文件的 Collector POS。单机用户直接覆盖安装 APK。Git 源码部署请使用下方源码升级方法。请先同步所有设备，暂停收银，确认有足够空间备份整个数据目录。使用原部署用户，在同时包含 `compose.yaml`、`.env`、`data/` 和 `pos-web/` 的目录运行以下命令。若安装位置不同，请替换第一行路径。

```sh
cd "$HOME/collector-pos" &&
curl -fL --retry 3 https://github.com/zchimou/Collector-POS-TCG-GOODS-SHOP/releases/download/v1.0.1/update-server.sh -o update-server.sh &&
sh update-server.sh
```

服务器无法访问 GitHub 时，可把同一发布页的 `update-server.sh` 和 `Collector-POS-Server-v1.0.1.zip` 上传到部署目录，运行 `sh update-server.sh ./Collector-POS-Server-v1.0.1.zip`。脚本需要 Docker Compose、tar、unzip 和 sha256sum，在线下载还需 curl。

脚本校验 ZIP 的 SHA-256，检查部署目录和 Compose 配置，短暂停止服务，将旧程序、配置和数据备份到部署目录旁的 `collector-pos-backup.*`，再重建容器并检查接口。完成后核对店铺、库存和最近的交易。备份含同步密钥，务必限制访问。程序升级失败时脚本尝试恢复旧程序并重启，保留当前数据。若恢复失败，请先停止容器并保留现场，按下面的备份恢复说明在空目录解压 `program.tar.gz` 和 `state.tar.gz`，再运行 `sh install.sh`。

此脚本只升级服务器和网页。若同时需要向设备推送 APK，请按下方「将新版 APK 发布到自建服务器」操作。

### 手动备份和升级

`data/` 保存服务端账本、同步历史、图片和发布的 APK。`.env` 保存服务配置和同步密钥。做完整备份时先停止容器，再复制这两项。备份应存放在权限受控的位置。

```sh
docker compose stop
umask 077
tar -czf "$HOME/collector-pos-backup-$(date +%F-%H%M%S).tar.gz" .env data
docker compose start
```

使用 ZIP 部署时，将新包解压到原部署目录，保留 `.env` 和 `data/`，再执行 `sh install.sh`。使用源码部署时，可切到对应发布标签后从 `server/` 执行安装脚本。恢复完整备份时，先停止容器，恢复到新的空部署目录并用相同版本启动，确认账本后再切换设备地址。

### 将新版 APK 发布到自建服务器

可直接在 Android 上覆盖安装官方发布的 APK。若希望设备通过自建服务器检查更新，在服务器部署目录使用 Node.js 22 运行：

```sh
node publish-apk.cjs /path/to/Collector-POS-v1.0.1.apk 1.0.1 3 "Collector POS 1.0.1"
```

`3` 是本次的 Android 内部版本号。发布后续版本时，命令参数需与 APK 内的版本一致，内部版本号要递增。服务器会在 `/api/update` 提供更新信息，应用在安装前核对包名、签名与文件完整性。



## 常见问题

| 现象 | 检查方法 |
| --- | --- |
| 安装脚本无法访问 Docker | 先确认 `docker compose version` 和 `docker info` 可以正常执行 |
| App 无法连接 | 核对服务器地址、端口、防火墙与证书，再检查 `docker compose ps` |
| 提示同步密钥不正确 | 使用目标服务器 `.env` 的 `SYNC_TOKEN`，留意复制时的空格 |
| 后台提示账号或密码不正确 | 确认第一台设备已同步，使用启用中的管理员账号 |
| 新品开关不可用 | 确认先用匹配的服务器包升级并上传账本，再联网打开 App 设置 |
