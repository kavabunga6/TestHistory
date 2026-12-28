// Load from an existing Jenkins pipeline once the Allure directory has been finalized.
// Supply TESTHISTORY_BASE_URL and TESTHISTORY_PROJECT_ID via the job or folder environment.
// The standalone CLI must already be verified and available on the agent.
// Grant launches:read, launches:write, uploads:read, uploads:write, results:read and artifacts:read.
def call(Map options) {
    if (!options.credentialId || !options.cli || !options.resultsDir || !(options.expectedResults?.toString() ==~ /[1-9][0-9]{0,4}/)) {
        error('Set credentialId, cli, resultsDir and the expected native result count')
    }
    if (!(env.BUILD_NUMBER ==~ /[0-9]+/)) {
        error('A Jenkins build number is required')
    }
    def state = ".testhistory-${env.BUILD_NUMBER}"
    withEnv(["TH_CLI=${options.cli}", "TH_RESULTS=${options.resultsDir}", "TH_COUNT=${options.expectedResults}",
             "TH_SCREENSHOTS=${options.minScreenshots == null ? 1 : options.minScreenshots}", "TH_STATE=${state}"]) {
        withCredentials([string(credentialsId: options.credentialId, variable: 'TESTHISTORY_TOKEN')]) {
            timeout(time: 45, unit: 'MINUTES') {
                if (isUnix()) {
                    sh(label: 'Publish and verify TestHistory report', script: '''
                        set +x
                        node "$TH_CLI" upload --results-dir "$TH_RESULTS" --expected-results "$TH_COUNT" \
                          --min-screenshots "$TH_SCREENSHOTS" --launch-name "$JOB_NAME #$BUILD_NUMBER" \
                          --build-number "$BUILD_NUMBER" --transport chunked --compression auto \
                          --resume-file "$TH_STATE.resume.json" --retries 2 --timeout-ms 60000 --wait-ms 600000 \
                          --output "$TH_STATE.receipt.json"
                    ''')
                } else {
                    bat(label: 'Publish and verify TestHistory report', script: '''
                        @echo off
                        node "%TH_CLI%" upload --results-dir "%TH_RESULTS%" --expected-results "%TH_COUNT%" ^
                          --min-screenshots "%TH_SCREENSHOTS%" --launch-name "%JOB_NAME% #%BUILD_NUMBER%" ^
                          --build-number "%BUILD_NUMBER%" --transport chunked --compression auto ^
                          --resume-file "%TH_STATE%.resume.json" --retries 2 --timeout-ms 60000 --wait-ms 600000 ^
                          --output "%TH_STATE%.receipt.json"
                    ''')
                }
            }
        }
    }
    archiveArtifacts artifacts: "${state}.receipt.json", fingerprint: true
}
return this
