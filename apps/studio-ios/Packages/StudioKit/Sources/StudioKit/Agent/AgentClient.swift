import Foundation

public protocol AgentTransport: Sendable {
    func createTask(_ request: CreateTaskRequest, idempotencyKey: String) async throws -> CreateTaskResponse
    func getTask(taskId: String) async throws -> AgentTaskSnapshot
    func cancelTask(taskId: String) async throws -> AgentTaskSnapshot
    func getPoints() async throws -> ManagedAgentPointsAccount
    func streamEvents(
        eventsURL: String,
        cursor: String?,
        lastEventID: String?
    ) -> AsyncThrowingStream<AgentEventEnvelope, Error>
}

/// Native Swift client for `@advjs/agent` v1/v2 endpoints with Bearer token auth & SSE resume.
public struct ManagedAgentClient: AgentTransport, Sendable {
    public let baseURL: URL
    public let protocolMode: AgentProtocolMode
    private let accessTokenProvider: @Sendable () async throws -> String
    private let session: URLSession

    public init(
        baseURL: URL,
        protocolMode: AgentProtocolMode = .v1,
        accessTokenProvider: @escaping @Sendable () async throws -> String,
        session: URLSession? = nil
    ) {
        self.baseURL = baseURL
        self.protocolMode = protocolMode
        self.accessTokenProvider = accessTokenProvider
        if let session {
            self.session = session
        }
        else {
            let config = URLSessionConfiguration.ephemeral
            config.httpShouldSetCookies = false
            config.httpCookieStorage = nil
            config.urlCache = nil
            config.timeoutIntervalForRequest = 30
            config.timeoutIntervalForResource = 600
            self.session = URLSession(configuration: config)
        }
    }

    public func createTask(_ request: CreateTaskRequest, idempotencyKey: String) async throws -> CreateTaskResponse {
        let body: Data
        do {
            switch protocolMode {
            case .v1:
                body = try JSONEncoder().encode(request)
            case .v2:
                body = try AgentV2Projector.encodeCreateRequest(request)
            }
        }
        catch let agentError as AgentError {
            throw AgentError(
                code: agentError.code,
                message: agentError.message,
                retryable: false,
                requestId: agentError.requestId,
                origin: .localValidation
            )
        }
        catch {
            throw AgentError(
                code: .invalidRequest,
                message: error.localizedDescription,
                retryable: false,
                origin: .localValidation
            )
        }

        let (data, statusCode) = try await performJSONRequestWithStatus(
            path: tasksPath,
            method: "POST",
            body: body,
            headers: ["Idempotency-Key": idempotencyKey]
        )

        do {
            switch protocolMode {
            case .v1:
                return try unwrapV1Envelope(CreateTaskResponse.self, from: data, httpStatus: statusCode)
            case .v2(let applicationId):
                return try AgentV2Projector.projectCreateResponse(from: data, applicationId: applicationId)
            }
        }
        catch let agentError as AgentError {
            throw AgentError(
                code: agentError.code,
                message: agentError.message,
                retryable: false,
                requestId: agentError.requestId,
                origin: .responseDecoding,
                httpStatus: statusCode
            )
        }
        catch {
            throw AgentError(
                code: .protocolUnsupported,
                message: "Managed AI create task response could not be decoded.",
                retryable: false,
                origin: .responseDecoding,
                httpStatus: statusCode
            )
        }
    }

    public func getTask(taskId: String) async throws -> AgentTaskSnapshot {
        let (data, statusCode) = try await performJSONRequestWithStatus(path: taskPath(taskId), method: "GET")
        do {
            switch protocolMode {
            case .v1:
                return try unwrapV1Envelope(AgentTaskSnapshot.self, from: data, httpStatus: statusCode)
            case .v2(let applicationId):
                return try AgentV2Projector.projectTaskSnapshot(from: data, applicationId: applicationId)
            }
        }
        catch let agentError as AgentError {
            throw AgentError(
                code: agentError.code,
                message: agentError.message,
                retryable: false,
                requestId: agentError.requestId,
                origin: .responseDecoding,
                httpStatus: statusCode
            )
        }
    }

    public func cancelTask(taskId: String) async throws -> AgentTaskSnapshot {
        let (data, statusCode) = try await performJSONRequestWithStatus(
            path: "\(taskPath(taskId))/cancel",
            method: "POST",
            headers: ["Idempotency-Key": "cancel:\(taskId)"]
        )
        do {
            switch protocolMode {
            case .v1:
                return try unwrapV1Envelope(AgentTaskSnapshot.self, from: data, httpStatus: statusCode)
            case .v2(let applicationId):
                return try AgentV2Projector.projectTaskSnapshot(from: data, applicationId: applicationId)
            }
        }
        catch let agentError as AgentError {
            throw AgentError(
                code: agentError.code,
                message: agentError.message,
                retryable: false,
                requestId: agentError.requestId,
                origin: .responseDecoding,
                httpStatus: statusCode
            )
        }
    }

    public func getPoints() async throws -> ManagedAgentPointsAccount {
        let path: String
        switch protocolMode {
        case .v1: path = "/v1/points/me"
        case .v2(let applicationId):
            let encoded = applicationId.addingPercentEncoding(withAllowedCharacters: .urlQueryAllowed) ?? applicationId
            path = "/v2/ai/points/me?applicationId=\(encoded)"
        }
        let (data, statusCode) = try await performJSONRequestWithStatus(path: path, method: "GET")
        switch protocolMode {
        case .v1:
            return try unwrapV1Envelope(ManagedAgentPointsAccount.self, from: data, httpStatus: statusCode)
        case .v2:
            do {
                return try JSONDecoder().decode(ManagedAgentPointsAccount.self, from: data)
            }
            catch {
                throw AgentError(
                    code: .protocolUnsupported,
                    message: "Points response was invalid",
                    origin: .responseDecoding,
                    httpStatus: statusCode
                )
            }
        }
    }

    public func streamEvents(
        eventsURL: String,
        cursor: String? = nil,
        lastEventID: String? = nil
    ) -> AsyncThrowingStream<AgentEventEnvelope, Error> {
        let protocolMode = self.protocolMode
        let accessTokenProvider = self.accessTokenProvider
        let session = self.session
        let baseURL = self.baseURL

        return AsyncThrowingStream { continuation in
            let task = Task {
                do {
                    let targetURL = try Self.resolveEventsURL(eventsURL, baseURL: baseURL, cursor: cursor)
                    let token = try await Self.fetchBearerToken(provider: accessTokenProvider)

                    var request = URLRequest(url: targetURL)
                    request.httpMethod = "GET"
                    request.cachePolicy = .reloadIgnoringLocalCacheData
                    request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
                    request.setValue("text/event-stream", forHTTPHeaderField: "Accept")
                    if let lastEventID, !lastEventID.isEmpty {
                        request.setValue(lastEventID, forHTTPHeaderField: "Last-Event-ID")
                    }
                    else if let cursor, !cursor.isEmpty {
                        request.setValue(cursor, forHTTPHeaderField: "Last-Event-ID")
                    }

                    let (bytes, response) = try await session.bytes(for: request)
                    guard let httpResponse = response as? HTTPURLResponse else {
                        throw AgentError(code: .upstreamError, message: "Invalid stream response", retryable: true)
                    }
                    guard (200 ..< 300).contains(httpResponse.statusCode) else {
                        var errorData = Data()
                        for try await byte in bytes {
                            if errorData.count < 65536 {
                                errorData.append(byte)
                            }
                        }
                        throw Self.mapAPIFailure(response: httpResponse, data: errorData)
                    }

                    var parser = AgentSSEParser(protocolMode: protocolMode)
                    var chunk = Data()
                    chunk.reserveCapacity(4096)
                    for try await byte in bytes {
                        try Task.checkCancellation()
                        chunk.append(byte)
                        // Flush on newline or chunk threshold so deltas stream incrementally.
                        if byte == 0x0A || chunk.count >= 1024 {
                            let events = try parser.append(chunk)
                            chunk.removeAll(keepingCapacity: true)
                            for event in events {
                                continuation.yield(event)
                            }
                        }
                    }
                    if !chunk.isEmpty {
                        for event in try parser.append(chunk) {
                            continuation.yield(event)
                        }
                    }
                    for event in try parser.finish() {
                        continuation.yield(event)
                    }
                    continuation.finish()
                }
                catch is CancellationError {
                    continuation.finish()
                }
                catch let urlError as URLError where urlError.code == .cancelled {
                    continuation.finish()
                }
                catch {
                    continuation.finish(throwing: error)
                }
            }
            continuation.onTermination = { _ in
                task.cancel()
            }
        }
    }

    // MARK: - Helpers

    private var tasksPath: String {
        switch protocolMode {
        case .v1:
            return "/v1/tasks"
        case .v2(let applicationId):
            let encoded = applicationId.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed) ?? applicationId
            return "/v2/ai/apps/\(encoded)/tasks"
        }
    }

    private func taskPath(_ taskId: String) -> String {
        let encoded = taskId.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed) ?? taskId
        return "\(tasksPath)/\(encoded)"
    }

    private func performJSONRequestWithStatus(
        path: String,
        method: String,
        body: Data? = nil,
        headers: [String: String] = [:]
    ) async throws -> (Data, Int) {
        let targetURL = try Self.resolveURL(path, baseURL: baseURL, origin: .localValidation)
        let token = try await Self.fetchBearerToken(provider: accessTokenProvider)

        var request = URLRequest(url: targetURL)
        request.httpMethod = method
        request.cachePolicy = .reloadIgnoringLocalCacheData
        request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        if let body {
            request.httpBody = body
            request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        }
        for (key, value) in headers {
            request.setValue(value, forHTTPHeaderField: key)
        }

        let data: Data
        let response: URLResponse
        do {
            (data, response) = try await session.data(for: request)
        }
        catch is CancellationError {
            throw CancellationError()
        }
        catch let urlError as URLError where urlError.code == .cancelled {
            throw CancellationError()
        }
        catch {
            throw AgentError(
                code: .upstreamError,
                message: "Could not reach the managed AI service.",
                retryable: true,
                origin: .clientTransport
            )
        }

        guard let httpResponse = response as? HTTPURLResponse else {
            throw AgentError(
                code: .upstreamError,
                message: "Invalid managed AI HTTP response",
                retryable: true,
                origin: .clientTransport
            )
        }
        guard (200 ..< 300).contains(httpResponse.statusCode) else {
            throw Self.mapAPIFailure(response: httpResponse, data: data)
        }
        return (data, httpResponse.statusCode)
    }

    private struct V1Envelope<Payload: Decodable>: Decodable {
        let protocolVersion: Int
        let data: Payload
    }

    private func unwrapV1Envelope<T: Decodable>(_ type: T.Type, from data: Data, httpStatus: Int) throws -> T {
        do {
            let envelope = try JSONDecoder().decode(V1Envelope<T>.self, from: data)
            guard envelope.protocolVersion == 1 else {
                throw AgentError(
                    code: .protocolUnsupported,
                    message: "Unsupported v1 response protocol version \(envelope.protocolVersion)",
                    origin: .responseDecoding,
                    httpStatus: httpStatus
                )
            }
            return envelope.data
        }
        catch let error as AgentError {
            throw error
        }
        catch {
            throw AgentError(
                code: .protocolUnsupported,
                message: "Managed AI v1 response was invalid",
                origin: .responseDecoding,
                httpStatus: httpStatus
            )
        }
    }

    private static func fetchBearerToken(provider: @Sendable () async throws -> String) async throws -> String {
        let token: String
        do {
            token = try await provider().trimmingCharacters(in: .whitespacesAndNewlines)
        }
        catch {
            throw AgentError(
                code: .unauthenticated,
                message: String(localized: "Your session expired. Sign in again before starting a managed AI task."),
                origin: .localValidation
            )
        }
        guard !token.isEmpty else {
            throw AgentError(
                code: .unauthenticated,
                message: String(localized: "Sign in to use managed AI."),
                origin: .localValidation
            )
        }
        return token
    }

    private static func resolveEventsURL(_ path: String, baseURL: URL, cursor: String?) throws -> URL {
        let resolved = try resolveURL(path, baseURL: baseURL, origin: .responseDecoding)
        guard let cursor, !cursor.isEmpty,
              var components = URLComponents(url: resolved, resolvingAgainstBaseURL: false)
        else {
            return resolved
        }
        var items = components.queryItems ?? []
        items.removeAll { $0.name == "cursor" }
        items.append(URLQueryItem(name: "cursor", value: cursor))
        components.queryItems = items
        guard let finalURL = components.url else {
            throw AgentError(code: .protocolUnsupported, message: "Invalid event stream URL", origin: .responseDecoding)
        }
        return finalURL
    }

    private static func resolveURL(_ path: String, baseURL: URL, origin: AgentErrorOrigin = .localValidation) throws -> URL {
        if path.hasPrefix("https://") || path.hasPrefix("http://") {
            guard let url = URL(string: path),
                  url.scheme == baseURL.scheme,
                  url.host == baseURL.host,
                  url.port == baseURL.port
            else {
                throw AgentError(code: .protocolUnsupported, message: "Event URL escaped the managed AI origin boundary", origin: origin)
            }
            return url
        }
        let cleaned = path.hasPrefix("/") ? String(path.dropFirst()) : path
        return baseURL.appending(path: cleaned)
    }

    private static func mapAPIFailure(response: HTTPURLResponse, data: Data) -> AgentError {
        struct ErrorEnvelope: Decodable {
            struct Detail: Decodable {
                let code: String?
                let category: String?
                let message: String?
                let retryable: Bool?
                let requestId: String?
            }
            let error: Detail?
        }

        let decoded = try? JSONDecoder().decode(ErrorEnvelope.self, from: data)
        let detail = decoded?.error
        let rawCode = detail?.code ?? "HTTP_\(response.statusCode)"
        let mappedCode = AgentErrorCode.fromServerCode(rawCode, category: detail?.category)
        let requestId = detail?.requestId ?? response.value(forHTTPHeaderField: "x-request-id")
        return AgentError(
            code: mappedCode,
            message: detail?.message ?? "The managed AI request failed (HTTP \(response.statusCode)).",
            retryable: detail?.retryable ?? (response.statusCode >= 500),
            requestId: requestId,
            origin: .serverRejection,
            httpStatus: response.statusCode
        )
    }
}
