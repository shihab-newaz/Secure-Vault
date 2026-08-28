.PHONY: help dev up down test test-backend test-frontend build lint migrate-up clean

help:
	@echo "SecureVault Developer Commands:"
	@echo "  make dev           - Start frontend and backend locally"
	@echo "  make up            - Start containers via Docker Compose"
	@echo "  make down          - Stop Docker Compose containers"
	@echo "  make test          - Run backend and frontend test suites"
	@echo "  make test-backend  - Run backend unit and invariant tests"
	@echo "  make test-frontend - Run frontend component and security tests"
	@echo "  make build         - Build production artifacts for both backend and frontend"
	@echo "  make lint          - Run linters and static analysis"

up:
	docker compose up -d --build

down:
	docker compose down

test-backend:
	cd backend && go test -v -race ./...

test-frontend:
	cd frontend && npm run test:run

test: test-backend test-frontend

build:
	cd backend && go build -o bin/server cmd/server/main.go
	cd frontend && npm run build

lint:
	cd backend && go vet ./...
	cd frontend && npm run lint

clean:
	rm -rf backend/bin frontend/dist
