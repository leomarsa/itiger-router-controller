# Stage 1: build a static binary
FROM golang:1.27-alpine AS builder
WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download
COPY *.go ./
RUN go test ./... && CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o /itiger-tunnel .

# Stage 2: nothing but the binary
FROM scratch
COPY --from=builder /itiger-tunnel /itiger-tunnel
ENTRYPOINT ["/itiger-tunnel"]
