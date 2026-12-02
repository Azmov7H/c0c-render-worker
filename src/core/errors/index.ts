export class ServiceUnavailableError extends Error {
    public readonly code: string;
    constructor(message = 'Service unavailable', code = 'SERVICE_UNAVAILABLE') {
        super(message);
        this.code = code;
    }
}

export class UnprocessableEntityError extends Error {
    public readonly code: string;
    constructor(message: string, code = 'UNPROCESSABLE_ENTITY') {
        super(message);
        this.code = code;
    }
}
