import AuthenticationServices
import CryptoKit
import SwiftUI

/// Same account as the iPhone app: email + password (new accounts confirm an
/// 8-digit emailed code), or Sign in with Apple.
struct SignInView: View {
    @Environment(AppModel.self) private var model
    @State private var email = ""
    @State private var password = ""
    @State private var code = ""
    @State private var creating = false
    @State private var awaitingCode = false
    @State private var busy = false
    @State private var error: String?
    @State private var nonce = ""

    var body: some View {
        VStack(spacing: 18) {
            Image(systemName: "leaf.fill").font(.system(size: 40)).foregroundStyle(DriftColor.sage)
            Text("Drift").font(.system(size: 34, weight: .semibold, design: .serif))
            Text("Earn your screen time. Sign in with your Drift account.")
                .foregroundStyle(.secondary)

            VStack(spacing: 10) {
                if awaitingCode {
                    Text("Enter the 8-digit code we emailed to \(email).").font(.callout)
                    TextField("Code", text: $code).textFieldStyle(.roundedBorder)
                    Button("Confirm") { run { try await model.backend.verifySignUp(email: email, code: code) } }
                        .buttonStyle(.borderedProminent).disabled(code.count != 8 || busy)
                } else {
                    TextField("Email", text: $email).textFieldStyle(.roundedBorder).textContentType(.username)
                    SecureField("Password", text: $password).textFieldStyle(.roundedBorder)
                        .textContentType(creating ? .newPassword : .password)
                    Button(creating ? "Create account" : "Sign in") {
                        run {
                            if creating {
                                try await model.backend.signUp(email: email, password: password)
                                awaitingCode = true
                            } else {
                                try await model.backend.signIn(email: email, password: password)
                            }
                        }
                    }
                    .buttonStyle(.borderedProminent)
                    .keyboardShortcut(.defaultAction)
                    .disabled(email.isEmpty || password.count < 8 || busy)
                    Button(creating ? "I have an account" : "Create an account") { creating.toggle() }
                        .buttonStyle(.link)
                }
            }
            .frame(width: 300)

            Divider().frame(width: 300)

            SignInWithAppleButton(.signIn) { request in
                nonce = Self.randomNonce()
                request.requestedScopes = [.email]
                request.nonce = Self.sha256(nonce)
            } onCompletion: { result in
                guard case .success(let auth) = result,
                      let cred = auth.credential as? ASAuthorizationAppleIDCredential,
                      let tokenData = cred.identityToken,
                      let token = String(data: tokenData, encoding: .utf8) else { return }
                let raw = nonce
                run { try await model.backend.signInWithApple(idToken: token, nonce: raw) }
            }
            .frame(width: 300, height: 34)

            if let error { Text(error).font(.callout).foregroundStyle(.red).frame(width: 300) }
            if busy { ProgressView().controlSize(.small) }
        }
        .padding(40)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
    }

    private func run(_ work: @escaping () async throws -> Void) {
        busy = true
        error = nil
        Task {
            do { try await work() } catch { self.error = "That didn't work. Check your details and try again." }
            busy = false
        }
    }

    private static func randomNonce() -> String {
        let chars = Array("0123456789ABCDEFGHIJKLMNOPQRSTUVXYZabcdefghijklmnopqrstuvwxyz-._")
        var rng = SystemRandomNumberGenerator()
        return String((0..<32).map { _ in chars[Int(rng.next() % UInt64(chars.count))] })
    }

    private static func sha256(_ s: String) -> String {
        SHA256.hash(data: Data(s.utf8)).map { String(format: "%02x", $0) }.joined()
    }
}
