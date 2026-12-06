.PHONY: help dev up down test test-backend test-frontend test-desktop build lint migrate-up clean desktop desktop-dist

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
	@echo "  make desktop       - Build and launch the Electron desktop app"
	@echo "  make desktop-dist  - Package desktop installers for this OS"
	@echo "  make test-desktop  - Run desktop shell and sidecar tests"

up:
	docker compose up -d --build

down:
	docker compose down

test-backend:
	cd backend && go test -v -race ./...

test-frontend:
	cd frontend && npm run test:run

test-desktop:
	cd desktop && npm run build:all && npm test

test: test-backend test-frontend

desktop:
	cd desktop && npm run dev

desktop-dist:
	cd desktop && npm run dist

build:
	cd backend && go build -o bin/server cmd/server/main.go
	cd frontend && npm run build

lint:
	cd backend && go vet ./...
	cd frontend && npm run lint

clean:
	rm -rf backend/bin frontend/dist desktop/build desktop/release
