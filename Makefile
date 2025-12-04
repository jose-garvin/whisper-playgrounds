SERVICE_NAME = whisper-node
IMAGE_NAME = whisper-node:pnpm
CONTAINER = whisper-node-container
PORT = 8000

# Audio test file
AUDIO_TEST = files/test.wav

# Build the image
.PHONY: build
build:
	docker build -t $(IMAGE_NAME) .

# Run the container
.PHONY: run
run:
	docker run -d -p $(PORT):$(PORT) --name $(CONTAINER) $(IMAGE_NAME)

# See the container logs
.PHONY: logs
logs:
	docker logs -f $(CONTAINER)

# Enter the container
.PHONY: sh
sh:
	docker exec -it $(CONTAINER) sh

# Stop the container
.PHONY: stop
stop:
	docker stop $(CONTAINER)

# Remove the container
.PHONY: remove
remove:
	docker rm $(CONTAINER)

# Remove the image
.PHONY: remove-image
remove-image:
	docker rmi $(IMAGE_NAME)

# Remove the container and image
.PHONY: remove-all
remove-all:
	docker stop $(CONTAINER)
	docker rm $(CONTAINER)
	docker rmi $(IMAGE_NAME)

# Rebuild the image
.PHONY: rebuild
rebuild:
	docker build --no-cache -t $(IMAGE_NAME) .


# Execute tests
.PHONY: test-rest
test-rest:
	@if [ ! -f "$(AUDIO_TEST)" ]; then \
		echo "Audio test file not found"; \
		exit 1; \
	fi
	curl -X POST http://localhost:$(PORT)/transcribe \
		-F "audio=@$(AUDIO_TEST)"
	
.PHONY: test-ws
test-ws:
	@echo "Testing WebSocket connection..."
	docker exec -it $(CONTAINER) node src/ws-client.js


.PHONY: clean
clean:
	docker stop $(CONTAINER) || true
	docker image rm $(IMAGE_NAME) || true