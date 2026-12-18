# 使用与本地相同的 Node.js 主版本
FROM node:24-alpine

# 安装 Nginx
RUN apk add --no-cache nginx

# 设置工作目录
WORKDIR /app

# 复制 package.json 和 package-lock.json
COPY package*.json ./

# 安装依赖
RUN apk add --no-cache --virtual .build-deps python3 make g++ \
    && npm ci --omit=dev --no-audit --no-fund \
    && apk del .build-deps

# 复制项目文件
COPY . .

# 静态资源由 Nginx worker 用户读取；Windows 上传的目录权限可能在镜像中表现为仅 root 可读
RUN chmod -R a+rX /app

# 创建数据目录
RUN mkdir -p /app/data /app/uploads /app/logs

# 配置 Nginx
COPY nginx.conf /etc/nginx/nginx.conf

# 暴露端口
EXPOSE 80

# 启动脚本
COPY docker-entrypoint.sh /docker-entrypoint.sh
RUN chmod +x /docker-entrypoint.sh

# 启动命令
CMD ["/docker-entrypoint.sh"]
