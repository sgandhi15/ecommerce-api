# ---- the flow site (flow/): static pages the API serves at /flow ----------
FROM node:24 AS flow

WORKDIR /usr/src/app/flow

RUN corepack enable

COPY flow/package.json flow/pnpm-lock.yaml ./

RUN pnpm install --frozen-lockfile

COPY flow/ ./

# writes ../public/flow
RUN pnpm build

# ---- the API -------------------------------------------------------------
FROM node:22

WORKDIR /usr/src/app

COPY package*.json ./

RUN npm install

COPY . .

RUN npm run build

COPY --from=flow /usr/src/app/public/flow ./public/flow

EXPOSE 3000

CMD ["node", "dist/main"]
