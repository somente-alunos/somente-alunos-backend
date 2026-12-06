import { Function_getContentFileFromR2, Function_getD1, Function_getFuncionName, Function_getResponseByR2ObjectBody, Function_getResponseError, Function_getStudentAcquiredContentUuidArray, Function_getStudentAuthenticated, Function_isError, Function_htmlToPdf } from "../function_global"
import { Function_injectViewerHeightReporterScript } from "../function_inject_viewer_height_reporter"


export class Class_GetStudentConteudoFile {
	public static async main(Parameter_request: Request, Parameter_env: Env, Parameter_context: ExecutionContext): Promise<Response> {
		try {
			// \/ Autentica aluno pelo JWT
			const Const_studentAuthenticated = await Function_getStudentAuthenticated(Parameter_request, Parameter_env, true)
			if (Function_isError(Const_studentAuthenticated)) {
				return Function_getResponseError(Const_studentAuthenticated, 451, 'Unauthorized student JWT')
			}
			// /\ Autentica aluno pelo JWT

			// \/ Le query param obrigatorio
			const Const_newUrl = new URL(Parameter_request.url)
			const Const_contentUuid = Const_newUrl.searchParams.get('content_uuid')?.trim()
			if (typeof Const_contentUuid !== 'string' || Const_contentUuid.length <= 1) {
				return Function_getResponseError({ typ: 'logical', msg: 'content_uuid query parameter is required', inf: { url: Parameter_request.url, searchParams: [...Const_newUrl.searchParams.entries()] }, loc: Function_getFuncionName(), err: true }, 452, 'Missing content_uuid')
			}
			// /\ Le query param obrigatorio

			// \/ Busca conteudo pelo UUID informado
			const Const_contentArray = await Function_getD1(Parameter_env, 'content', 1, 1, ['content_uuid', 'student_uuid_content', 'preview_file_uuid_content', 'full_file_uuid_content', 'verified_content', 'name_content', 'current_price_content'], {
				content_uuid: Const_contentUuid
			})
			if (Function_isError(Const_contentArray)) {
				return Function_getResponseError(Const_contentArray, 453, 'Error fetching content by UUID')
			}

			const Const_content = Const_contentArray?.[0]
			if (!Const_content) {
				return Function_getResponseError({ typ: 'logical', msg: 'Content not found', inf: { Const_contentUuid }, loc: Function_getFuncionName(), err: true }, 454, 'Content not found')
			}

			if (!Const_content.verified_content) {
				return Function_getResponseError({ typ: 'logical', msg: 'Content is not approved by admin', inf: { Const_contentUuid }, loc: Function_getFuncionName(), err: true }, 455, 'Content not available')
			}
			// /\ Busca conteudo pelo UUID informado

			// \/ Decide se aluno recebe arquivo completo ou preview
			const Const_acquiredContentUuidArray = await Function_getStudentAcquiredContentUuidArray(Parameter_env, Const_studentAuthenticated.student_uuid)
			if (Function_isError(Const_acquiredContentUuidArray)) {
				return Function_getResponseError(Const_acquiredContentUuidArray, 456, 'Error fetching acquired content')
			}

			const Const_isAcquiredContent = Const_acquiredContentUuidArray.includes(Const_content.content_uuid)
			const Const_isContentOwner = Const_content.student_uuid_content === Const_studentAuthenticated.student_uuid
			const Const_isFreeContent = Const_content.current_price_content <= 0
			const Const_useFullContent = Const_studentAuthenticated.isAllContentUnlocked || Const_isAcquiredContent || Const_isContentOwner || Const_isFreeContent
			const Const_fileUuid = Const_useFullContent ? Const_content.full_file_uuid_content : Const_content.preview_file_uuid_content
			if (typeof Const_fileUuid !== 'string' || Const_fileUuid.length <= 1) {
				return Function_getResponseError({ typ: 'logical', msg: 'Requested content file UUID is empty', inf: { Const_contentUuid, Const_useFullContent, Const_isAcquiredContent, Const_isContentOwner, Const_isFreeContent }, loc: Function_getFuncionName(), err: true }, 457, 'Content file not available')
			}
			// /\ Decide se aluno recebe arquivo completo ou preview

			// \/ Busca arquivo no R2
			const Const_r2ObjectBody = await Function_getContentFileFromR2(Parameter_env, Const_fileUuid)
			if (Function_isError(Const_r2ObjectBody)) {
				return Function_getResponseError(Const_r2ObjectBody, 458, 'Error fetching content file from R2')
			}

			if (Const_r2ObjectBody === null) {
				return Function_getResponseError({ typ: 'logical', msg: 'Content file UUID was not found in R2', inf: { Const_contentUuid, Const_fileUuid }, loc: Function_getFuncionName(), err: true }, 459, 'Content file not found')
			}
			// /\ Busca arquivo no R2

			// \/ Se requisitado, retorne PDF para download (se já for PDF ou convertendo HTML)
			const Const_pdfDownloadParam = Const_newUrl.searchParams.get('pdf_download')?.trim()
			const Const_wantPdfDownload = Const_pdfDownloadParam === 'true'

			if (Const_wantPdfDownload) {
				const Const_headersMeta = new Headers()
				try {
					Const_r2ObjectBody.writeHttpMetadata(Const_headersMeta)
				} catch {}

				const Const_contentTypeFromHeaders = (Const_headersMeta.get('content-type') || '').toLowerCase()
				const Const_storedContentType = (Const_r2ObjectBody.customMetadata && (Const_r2ObjectBody.customMetadata.stored_content_type || Const_r2ObjectBody.customMetadata.storedContentType)) || ''
				const Const_originalFileName = (Const_r2ObjectBody.customMetadata && Const_r2ObjectBody.customMetadata.original_file_name) || ''
				const Const_lowerContentType = (Const_contentTypeFromHeaders + ' ' + Const_storedContentType).toLowerCase()
				const Const_isPdf = Const_lowerContentType.includes('application/pdf') || (typeof Const_originalFileName === 'string' && Const_originalFileName.toLowerCase().endsWith('.pdf'))

				if (Const_isPdf) {
					const Const_arrayBufferPdf = await Const_r2ObjectBody.arrayBuffer()
					const Let_filenameParts: Array<string> = ['completo']
					if (Let_filenameParts.length === 1) Let_filenameParts.push(Const_content.name_content || Const_content.content_uuid)
					const Const_fileNameFinal = `${Let_filenameParts.join('_')}.pdf`

					return new Response(Const_arrayBufferPdf, {
						status: 200,
						headers: {
							'Content-Type': 'application/pdf',
							'Content-Disposition': `attachment; filename="${Const_fileNameFinal}"`
						}
					})
				}

				// Planilha, Word, zip... (so o admin posta): baixa o arquivo como foi postado, sem converter
				const Const_isHtmlStored = Const_lowerContentType.includes('text/html') || Const_lowerContentType.includes('application/xhtml+xml')
				if (!Const_isHtmlStored) {
					const Const_originalExtensionMatch = String(Const_originalFileName).toLowerCase().match(/\.([a-z0-9]{1,8})$/)
					const Const_extensionDownload = Const_originalExtensionMatch ? Const_originalExtensionMatch[1] : 'bin'
					const Const_fileNameDownload = `completo_${Const_content.name_content || Const_content.content_uuid}.${Const_extensionDownload}`
					return new Response(Const_r2ObjectBody.body, {
						status: 200,
						headers: {
							'Content-Type': Const_contentTypeFromHeaders || 'application/octet-stream',
							'Content-Disposition': `attachment; filename="${Const_fileNameDownload}"`
						}
					})
				}

				// HTML -> convert to PDF
				const Const_html = await Const_r2ObjectBody.text()

				// Pega PDF no R2 cache \/
				let Let_pdfOrError: string | ArrayBuffer | Type_isError

				const Const_keyCachePdf = `pdf_cache_${Const_fileUuid}`
				const Const_cacheArrayBufferOrNull = await Parameter_env.R2_somenteAlunosAll2?.get(Const_keyCachePdf)

				if (Const_cacheArrayBufferOrNull) {
					Let_pdfOrError = await Const_cacheArrayBufferOrNull.arrayBuffer()
				}
				// Pega PDF no R2 cache /\

				else {
					Let_pdfOrError = await Function_htmlToPdf(Parameter_env, Const_html)
					if (!(Let_pdfOrError instanceof ArrayBuffer)) {
						return Function_getResponseError({ typ: 'logical', msg: 'Error generating PDF from HTML', inf: { result: Let_pdfOrError }, loc: Function_getFuncionName(), err: true }, 460, 'PDF generation error')
					}

					// Salva PDF no R2 cache \/
					await Parameter_env.R2_somenteAlunosAll2?.put(Const_keyCachePdf, Let_pdfOrError, {
						httpMetadata: {
							contentType: 'application/pdf'
						},
						customMetadata: {
							createDate: new Date().toISOString()
						}
					})
					// Salva PDF no R2 cache /\
				}

				const Let_filenameParts2: Array<string> = ['completo']
				if (Let_filenameParts2.length === 1) Let_filenameParts2.push(Const_content.name_content || Const_content.content_uuid)
				const Const_fileNameFinal2 = `${Let_filenameParts2.join('_')}.pdf`

				return new Response(Let_pdfOrError, {
					status: 200,
					headers: {
						'Content-Type': 'application/pdf',
						'Content-Disposition': `attachment; filename="${Const_fileNameFinal2}"`
					}
				})
			}
			// /\ Se requisitado, retorne PDF para download (se já for PDF ou convertendo HTML)

			// \/ Retorna arquivo final
			// O frontend aponta o iframe (sandbox="allow-scripts") direto para esta URL. Para o HTML
			// do aluno reportar a propria altura ao parent, injetamos aqui o <script> medidor antes
			// de servir. Conteudo nao-HTML (ex: PDF) continua sendo servido por streaming, sem alteracao.
			const Const_frontendOrigin = typeof Parameter_env.Env_originFrontend === 'string' ? Parameter_env.Env_originFrontend : ''

			// Descobre o content-type gravado no R2 para decidir se injeta o medidor.
			const Const_r2Headers = new Headers()
			try {
				Const_r2ObjectBody.writeHttpMetadata(Const_r2Headers)
			} catch {}
			const Const_r2ContentType = (Const_r2Headers.get('content-type') || '').toLowerCase()
			const Const_isHtmlResponse = Const_r2ContentType.includes('text/html') || Const_r2ContentType.includes('application/xhtml+xml')

			if (Const_isHtmlResponse) {
				const Const_htmlOriginal = await Const_r2ObjectBody.text()
				const Const_htmlInjected = Function_injectViewerHeightReporterScript(Const_htmlOriginal, Const_frontendOrigin)

				const Const_htmlHeaders = new Headers()
				Const_htmlHeaders.set('content-type', Const_r2Headers.get('content-type') || 'text/html; charset=utf-8')
				Const_htmlHeaders.set('content-disposition', `inline; filename="${Const_r2ObjectBody.key}"`)
				// Cache no navegador do proprio aluno (private, nunca CDN/compartilhado) por 5 min, para
				// reabrir o mesmo conteudo ser instantaneo sem refazer JWT + D1 + busca no R2. O frontend
				// separa preview e full pelo query param `type`, entao cada modo tem sua propria entrada de
				// cache e a compra (preview->full) nao mostra a versao antiga. `type` NUNCA autoriza acesso:
				// o full/preview e sempre decidido acima pela autenticacao (Const_useFullContent).
				Const_htmlHeaders.set('cache-control', 'private, max-age=300')
				// So o proprio frontend pode embutir o conteudo pago num iframe.
				if (Const_frontendOrigin) {
					Const_htmlHeaders.set('content-security-policy', `frame-ancestors ${Const_frontendOrigin}`)
				}
				Const_htmlHeaders.set('x-content-file-mode', Const_useFullContent ? 'full' : 'preview')

				return new Response(Const_htmlInjected, { status: 200, headers: Const_htmlHeaders })
			}

			// Nem HTML nem PDF (planilha, Word...): o visualizador mostra a previa (PDF/HTML), se houver; o Baixar continua
			// entregando o arquivo completo. Sem previa mostravel, mostra um aviso para usar o Baixar.
			if (!Const_r2ContentType.includes('application/pdf')) {
				const Const_previewFileUuid = Const_content.preview_file_uuid_content
				if (Const_useFullContent && typeof Const_previewFileUuid === 'string' && Const_previewFileUuid.length > 1 && Const_previewFileUuid !== Const_fileUuid) {
					const Const_previewObjectBody = await Function_getContentFileFromR2(Parameter_env, Const_previewFileUuid)
					if (!Function_isError(Const_previewObjectBody) && Const_previewObjectBody !== null) {
						const Const_previewHeaders = new Headers()
						try {
							Const_previewObjectBody.writeHttpMetadata(Const_previewHeaders)
						} catch {}
						const Const_previewContentType = (Const_previewHeaders.get('content-type') || '').toLowerCase()

						if (Const_previewContentType.includes('text/html') || Const_previewContentType.includes('application/xhtml+xml')) {
							const Const_previewHtml = Function_injectViewerHeightReporterScript(await Const_previewObjectBody.text(), Const_frontendOrigin)
							const Const_previewHtmlHeaders = new Headers()
							Const_previewHtmlHeaders.set('content-type', Const_previewHeaders.get('content-type') || 'text/html; charset=utf-8')
							Const_previewHtmlHeaders.set('cache-control', 'private, max-age=300')
							if (Const_frontendOrigin) {
								Const_previewHtmlHeaders.set('content-security-policy', `frame-ancestors ${Const_frontendOrigin}`)
							}
							Const_previewHtmlHeaders.set('x-content-file-mode', 'full')
							return new Response(Const_previewHtml, { status: 200, headers: Const_previewHtmlHeaders })
						}

						if (Const_previewContentType.includes('application/pdf')) {
							const Const_previewResponse = Function_getResponseByR2ObjectBody(Const_previewObjectBody)
							if (Const_frontendOrigin) {
								Const_previewResponse.headers.set('content-security-policy', `frame-ancestors ${Const_frontendOrigin}`)
							}
							Const_previewResponse.headers.set('x-content-file-mode', 'full')
							return Const_previewResponse
						}
					}
				}

				const Const_htmlNotice = `<!DOCTYPE html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head><body style="font-family:Arial,sans-serif;text-align:center;padding:48px 16px;color:#334155"><p style="font-size:17px;margin:0 0 8px">Este conteúdo é um arquivo para baixar.</p><p style="font-size:14px;margin:0;color:#64748b">${Const_useFullContent ? 'Use o botão de baixar para abrir no seu aparelho.' : 'Depois da compra, use o botão de baixar para abrir no seu aparelho.'}</p></body></html>`
				const Const_noticeHeaders = new Headers()
				Const_noticeHeaders.set('content-type', 'text/html; charset=utf-8')
				Const_noticeHeaders.set('cache-control', 'private, max-age=300')
				if (Const_frontendOrigin) {
					Const_noticeHeaders.set('content-security-policy', `frame-ancestors ${Const_frontendOrigin}`)
				}
				Const_noticeHeaders.set('x-content-file-mode', Const_useFullContent ? 'full' : 'preview')
				return new Response(Function_injectViewerHeightReporterScript(Const_htmlNotice, Const_frontendOrigin), { status: 200, headers: Const_noticeHeaders })
			}

			const Const_response = Function_getResponseByR2ObjectBody(Const_r2ObjectBody)
			if (Const_frontendOrigin) {
				Const_response.headers.set('content-security-policy', `frame-ancestors ${Const_frontendOrigin}`)
			}
			Const_response.headers.set('x-content-file-mode', Const_useFullContent ? 'full' : 'preview')
			return Const_response
			// /\ Retorna arquivo final
		}

		catch (Parameter_error) {
			return Function_getResponseError({ typ: 'catch', msg: 'Unhandled error getting student content file', inf: { Parameter_error, Parameter_context, Parameter_request, Parameter_env }, loc: Function_getFuncionName(), err: true }, 499, 'Unhandled endpoint error')
		}
	}
}
