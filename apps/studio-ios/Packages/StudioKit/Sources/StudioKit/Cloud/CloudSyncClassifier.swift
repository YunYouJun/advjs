import Foundation

/// Swift parity implementation of `classifySyncCandidates` in `apps/studio/src/utils/cloudSync.ts`.
public enum CloudSyncClassifier {
    public static func classify(
        localPaths: [String: Int64],
        cloudPaths: [String: Int64],
        baselineMs: Int64?
    ) -> [SyncCandidate] {
        let allPaths = Set(localPaths.keys).union(cloudPaths.keys).sorted()
        var result: [SyncCandidate] = []
        result.reserveCapacity(allPaths.count)

        for path in allPaths {
            let local = localPaths[path]
            let cloud = cloudPaths[path]

            if let local, cloud == nil {
                result.append(SyncCandidate(path: path, decision: .upload, localMtimeMs: local))
                continue
            }
            if local == nil, let cloud {
                result.append(SyncCandidate(path: path, decision: .download, cloudMtimeMs: cloud))
                continue
            }
            guard let local, let cloud else {
                continue
            }

            guard let baselineMs else {
                if local > cloud {
                    result.append(SyncCandidate(path: path, decision: .upload, localMtimeMs: local, cloudMtimeMs: cloud))
                }
                else if cloud > local {
                    result.append(SyncCandidate(path: path, decision: .download, localMtimeMs: local, cloudMtimeMs: cloud))
                }
                else {
                    result.append(SyncCandidate(path: path, decision: .noop, localMtimeMs: local, cloudMtimeMs: cloud))
                }
                continue
            }

            let localChanged = local > baselineMs
            let cloudChanged = cloud > baselineMs

            if localChanged, cloudChanged {
                result.append(SyncCandidate(path: path, decision: .conflict, localMtimeMs: local, cloudMtimeMs: cloud))
            }
            else if localChanged {
                result.append(SyncCandidate(path: path, decision: .upload, localMtimeMs: local, cloudMtimeMs: cloud))
            }
            else if cloudChanged {
                result.append(SyncCandidate(path: path, decision: .download, localMtimeMs: local, cloudMtimeMs: cloud))
            }
            else {
                result.append(SyncCandidate(path: path, decision: .noop, localMtimeMs: local, cloudMtimeMs: cloud))
            }
        }

        return result
    }
}
